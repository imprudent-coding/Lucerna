import {
  distance,
  lightLevelAt,
  pointSegmentDistance,
  viewPoint,
  type CreatureView,
  type Point,
} from "@lucerna/engine";
import type {
  DoorDrawing,
  LightDrawing,
  MapDrawing,
  MapRenderer,
  SightDrawing,
  TokenDrawing,
} from "../rendering/map-renderer.ts";
import { isToggleable, type World } from "./world.ts";

/** What the map shows: what the party sees, what one character sees, or all of it without fog. */
export type Viewer = "party" | "everything" | `c${number}`;

export const TOKEN_COLORS = ["#e9b45c", "#6fb7e9", "#8fce7a", "#ef8fa9", "#c3a2f2"] as const;
/** In squares. */
const TOKEN_RADIUS = 0.4;
const DOOR_REACH = 0.3;
const OUTDOORS = { day: "bright", twilight: "dim", night: "darkness" } as const;

/** All that is needed to draw. Computing it includes finding which tokens are visible. */
export interface Picture {
  readonly world: World;
  readonly viewer: Viewer;
  readonly tokens: readonly TokenDrawing[];
}

export function preparePicture(world: World, viewer: Viewer, selectedId: string): Picture {
  return { world, viewer, tokens: drawTokens(world, viewer, selectedId) };
}

/** Passes to the renderer only what changed since the last picture, then draws. */
export class Painter {
  readonly #renderer: MapRenderer;
  #last: Picture | undefined;

  constructor(renderer: MapRenderer) {
    this.#renderer = renderer;
  }

  show(picture: Picture): void {
    const last = this.#last;
    const { world, viewer, tokens } = picture;
    const isNewViewer = viewer !== last?.viewer;
    // Opening a door changes the scene, but not its walls.
    if (world.cut !== last?.world.cut || isNewViewer) {
      this.#renderer.setMap(drawMap(world, viewer));
    }
    if (world.scene !== last?.world.scene) this.#renderer.setDoors(drawDoors(world));
    if (world.lighting !== last?.world.lighting) this.#renderer.setLight(drawLight(world));
    if (world.views !== last?.world.views || isNewViewer) {
      this.#renderer.setSight(drawSight(world, viewer));
    }
    this.#renderer.setTokens(tokens);
    this.#renderer.draw();
    this.#last = picture;
  }
}

function viewsOf(world: World, viewer: Exclude<Viewer, "everything">): readonly CreatureView[] {
  if (viewer === "party") return world.views;
  return world.views.filter(({ creature }) => creature.id === viewer);
}

export function drawMap({ scene, cut }: World, viewer: Viewer): MapDrawing {
  const segmentsOf = (type: string) =>
    cut.openings.flatMap(({ segment }, i) => (scene.openings[i]?.type === type ? [segment] : []));
  const secretDoors = segmentsOf("secret_door");
  const showsSecrets = viewer === "everything";
  return {
    ...scene.image,
    gridSize: scene.grid.size,
    indoor: scene.zones.map(({ polygon }) => polygon),
    walls: showsSecrets ? cut.walls : [...cut.walls, ...secretDoors],
    secretDoors: showsSecrets ? secretDoors : [],
    windows: segmentsOf("window"),
    lights: scene.lights,
  };
}

export function drawDoors({ scene, cut }: World): DoorDrawing[] {
  return cut.openings.flatMap(({ segment }, i) => {
    const opening = scene.openings[i];
    return opening?.type === "door" ? [{ segment, isOpen: opening.state === "open" }] : [];
  });
}

export function drawLight({ lighting }: World): LightDrawing {
  return {
    outdoors: OUTDOORS[lighting.ambientLight],
    lights: lighting.lights.map(({ light, bright, lit }) => ({
      color: light.color,
      bright: { center: light.position, polygon: bright },
      lit: { center: light.position, polygon: lit },
    })),
  };
}

export function drawSight(world: World, viewer: Viewer): SightDrawing | null {
  if (viewer === "everything") return null;
  const views = viewsOf(world, viewer);
  return {
    sight: views.map(({ creature, sight }) => ({ center: creature.position, polygon: sight })),
    darkvision: views.map(({ creature, darkvision }) => ({
      center: creature.position,
      polygon: darkvision,
    })),
  };
}

/** The tokens that the viewer sees. A character always sees its own. */
export function drawTokens(world: World, viewer: Viewer, selectedId: string): TokenDrawing[] {
  return world.views.flatMap(({ creature: { id, position } }, i) => {
    const seen =
      viewer === "everything"
        ? { level: lightLevelAt(world.lighting, position), gray: false }
        : viewPoint(viewsOf(world, viewer), world.lighting, position);
    if (seen === null) return [];
    return [
      {
        id,
        label: String(i + 1),
        position,
        radius: TOKEN_RADIUS * world.scene.grid.size,
        color: TOKEN_COLORS[i % TOKEN_COLORS.length] ?? TOKEN_COLORS[0],
        level: seen.level,
        isGray: seen.gray,
        isSelected: id === selectedId,
      },
    ];
  });
}

/** The token under a point, among those drawn. The last ones are above the others. */
export function tokenAt(tokens: readonly TokenDrawing[], point: Point): TokenDrawing | undefined {
  return tokens.findLast(({ position, radius }) => distance(position, point) <= radius);
}

/** The id of the door under a point. */
export function doorAt({ scene, cut }: World, [x, y]: Point): string | undefined {
  const reach = DOOR_REACH * scene.grid.size;
  return scene.openings.find((opening, i) => {
    const segment = cut.openings[i]?.segment;
    return (
      isToggleable(opening) && segment !== undefined && pointSegmentDistance(x, y, segment) <= reach
    );
  })?.id;
}

/** The largest size with the proportions of the map that fits in the space. */
export function fit(
  image: { width: number; height: number },
  space: { width: number; height: number },
): { width: number; height: number } {
  const scale = Math.min(space.width / image.width, space.height / image.height);
  return { width: image.width * scale, height: image.height * scale };
}
