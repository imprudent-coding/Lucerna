import type { Point } from "@lucerna/engine";
import type { MapRenderer } from "../rendering/map-renderer.ts";
import {
  doorAt,
  fit,
  Painter,
  preparePicture,
  tokenAt,
  type Picture,
  type Viewer,
} from "./picture.ts";
import type { Change, Timings } from "./timings.ts";
import { moveCharacter, toggleDoor, type World } from "./world.ts";

export interface MapSettings {
  readonly world: World;
  readonly viewer: Viewer;
  readonly selectedId: string;
  readonly timings: Timings;
  /** Called once at the end of a drag, and when a door changes. */
  readonly onChange: (world: World) => void;
  readonly onSelect: (id: string) => void;
}

interface Drag {
  readonly id: string;
  readonly pointerId: number;
  /** From the pointer to the center of the token. */
  readonly offset: Point;
  /** Where the token must go, until the next frame takes it there. */
  target: Point | null;
  request: number;
  lastFrame: number | null;
}

const WARM_UP_MOVES = 40;
const WARM_UP_DRAWINGS = 4;

/**
 * Follows the pointer on the canvas and redraws it. During a drag it works without React, so that
 * only the engine and the drawing count.
 */
export class MapController {
  readonly #renderer: MapRenderer;
  readonly #painter: Painter;
  readonly #listeners = new AbortController();
  #settings: MapSettings;
  #picture: Picture;
  #drag: Drag | null = null;

  constructor(renderer: MapRenderer, settings: MapSettings) {
    this.#renderer = renderer;
    this.#painter = new Painter(renderer);
    this.#settings = settings;
    this.#picture = preparePicture(settings.world, settings.viewer, settings.selectedId);
    this.#painter.show(this.#picture);

    const { canvas } = renderer;
    const { signal } = this.#listeners;
    canvas.addEventListener("pointerdown", this.#press, { signal });
    canvas.addEventListener("pointermove", this.#move, { signal });
    // It follows both the release of the button and an interruption by the browser.
    canvas.addEventListener("lostpointercapture", this.#drop, { signal });
  }

  update(settings: MapSettings): void {
    const { world, viewer, selectedId } = settings;
    const last = this.#settings;
    this.#settings = settings;
    const isSame = viewer === last.viewer && selectedId === last.selectedId;
    if (isSame && (world === last.world || world === this.#picture.world)) return;
    // During a drag the page still has the world of before, which the drag goes on from.
    this.#show(world === last.world ? this.#picture.world : world);
  }

  /** Fits the map in the space, in pixels of the page. */
  resize(width: number, height: number): void {
    const size = fit(this.#settings.world.scene.image, { width, height });
    if (size.width < 1 || size.height < 1) return;
    this.#renderer.resize(size.width, size.height, window.devicePixelRatio);
    this.#renderer.draw();
  }

  /** The first computations take many times longer: this does them before any interaction. */
  warmUp(): void {
    const { world, viewer, selectedId } = this.#settings;
    const { width, height } = world.scene.image;
    const door = world.scene.openings.find(({ type }) => type === "door");
    for (let i = 0; i < WARM_UP_MOVES; i++) {
      const view = world.views[i % world.views.length];
      if (view === undefined) return;
      const along = (i + 0.5) / WARM_UP_MOVES;
      const moved = moveCharacter(world, view.creature.id, [along * width, along * height]);
      const isDrawn = i < WARM_UP_DRAWINGS;
      const changed = isDrawn && door !== undefined ? toggleDoor(moved, door.id) : moved;
      const picture = preparePicture(changed, viewer, selectedId);
      if (isDrawn) this.#painter.show(picture);
    }
    this.#show(world);
  }

  dispose(): void {
    if (this.#drag) cancelAnimationFrame(this.#drag.request);
    this.#drag = null;
    this.#listeners.abort();
    this.#renderer.dispose();
  }

  #show(world: World): void {
    this.#picture = preparePicture(world, this.#settings.viewer, this.#settings.selectedId);
    this.#painter.show(this.#picture);
  }

  #measure(change: Change, next: () => World): void {
    const { viewer, selectedId, timings } = this.#settings;
    const start = performance.now();
    this.#picture = preparePicture(next(), viewer, selectedId);
    const computed = performance.now();
    this.#painter.show(this.#picture);
    const end = performance.now();
    timings.add("engine", start, computed, change);
    timings.add("update", start, end, change);
  }

  readonly #press = (event: PointerEvent) => {
    if (event.button !== 0 || this.#drag) return;
    const point = this.#toMap(event);
    const token = tokenAt(this.#picture.tokens, point);
    if (!token) {
      const door = doorAt(this.#picture.world, point);
      if (door === undefined) return;
      this.#measure("door", () => toggleDoor(this.#picture.world, door));
      this.#settings.onChange(this.#picture.world);
      return;
    }
    this.#settings.onSelect(token.id);
    const [x, y] = token.position;
    this.#drag = {
      id: token.id,
      pointerId: event.pointerId,
      offset: [x - point[0], y - point[1]],
      target: null,
      request: requestAnimationFrame(this.#frame),
      lastFrame: null,
    };
    this.#renderer.canvas.setPointerCapture(event.pointerId);
    this.#renderer.canvas.style.cursor = "grabbing";
  };

  readonly #move = (event: PointerEvent) => {
    const point = this.#toMap(event);
    const drag = this.#drag;
    if (!drag) {
      this.#renderer.canvas.style.cursor = this.#cursorAt(point);
    } else if (event.pointerId === drag.pointerId) {
      drag.target = [point[0] + drag.offset[0], point[1] + drag.offset[1]];
    }
  };

  readonly #drop = (event: PointerEvent) => {
    const drag = this.#drag;
    if (drag?.pointerId !== event.pointerId) return;
    cancelAnimationFrame(drag.request);
    this.#follow(drag);
    this.#drag = null;
    this.#renderer.canvas.style.cursor = this.#cursorAt(this.#toMap(event));
    this.#settings.onChange(this.#picture.world);
  };

  /** At most one update for each frame, however often the pointer moves. */
  readonly #frame = (time: number) => {
    const drag = this.#drag;
    if (!drag) return;
    drag.request = requestAnimationFrame(this.#frame);
    if (drag.lastFrame !== null) {
      this.#settings.timings.add("frame", drag.lastFrame, time, "move");
    }
    drag.lastFrame = time;
    this.#follow(drag);
  };

  #follow(drag: Drag): void {
    const { target } = drag;
    if (target === null) return;
    drag.target = null;
    this.#measure("move", () => moveCharacter(this.#picture.world, drag.id, target));
  }

  #cursorAt(point: Point): string {
    if (tokenAt(this.#picture.tokens, point)) return "grab";
    return doorAt(this.#picture.world, point) === undefined ? "default" : "pointer";
  }

  #toMap({ clientX, clientY }: PointerEvent): Point {
    const { left, top, width, height } = this.#renderer.canvas.getBoundingClientRect();
    const { image } = this.#picture.world.scene;
    return [((clientX - left) / width) * image.width, ((clientY - top) / height) * image.height];
  }
}
