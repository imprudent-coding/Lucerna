import type { Point } from "@lucerna/engine";
import { Container, WebGLRenderer } from "pixi.js";
// Lets PixiJS work under a content security policy without `unsafe-eval`.
import "pixi.js/unsafe-eval";
import {
  between,
  fitRect,
  limitCamera,
  panBy,
  toMap,
  toScreen,
  visibleRect,
  zoomAt,
  type Camera,
  type Rect,
  type Size,
} from "./camera.ts";
import { FogQueue } from "./fog-queue.ts";
import { MapInput } from "./map-input.ts";
import type {
  CameraOptions,
  FogMarks,
  MapModel,
  MapPointerEvent,
  MapView,
  MapViewOptions,
  ShapeLayer,
} from "./map-view.ts";
import { PixiFogMarks } from "./pixi-fog-marks.ts";
import { PixiGrid } from "./pixi-grid.ts";
import { PixiMapLight } from "./pixi-map-light.ts";
import { PixiPicture } from "./pixi-picture.ts";
import { PixiShapes } from "./pixi-shapes.ts";
import { TokenImages, type TokenImage } from "./pixi-textures.ts";
import { PixiToken, type TokenContext } from "./pixi-token.ts";
import { Retries } from "./retries.ts";
import type { MapShape } from "./shapes.ts";
import { squareAt } from "./squares.ts";
import { easeOut, GLIDE_MS, TokenBoard, type Drop } from "./token-board.ts";
import { ToolPointer } from "./tool-pointer.ts";

const ZOOM_STEP = 1.5;
const FLIGHT_MS = 300;
/** The framing of the players' screen changes more slowly, to be followed from a distance. */
const FRAMING_MS = 900;
/** For a new map on the players' screen, from black. */
const MAP_FADE_MS = 700;
/** How long dropped tokens wait for the model to change. */
const ANSWER_MS = 1000;
const GHOST_ALPHA = 0.35;
/** For a token that the players start or stop seeing. */
const TOKEN_FADE_MS = 250;

const EMPTY_MAP: MapModel = {
  image: { source: "", width: 1, height: 1 },
  grid: { size: 1, offsetX: 0, offsetY: 0, isShown: false },
  tokens: [],
};

/** A map that is loading while nothing is on the screen. */
interface NextMap {
  model: MapModel;
  readonly picture: PixiPicture;
  /** Kept in memory, so that its tokens appear with their images. */
  images: readonly TokenImage[];
}

const isSameRect = (a: Rect | null | undefined, b: Rect | null | undefined) =>
  a === b ||
  (a != null &&
    b != null &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height);

export class PixiMapView implements MapView {
  readonly canvas: HTMLCanvasElement;
  readonly #container: HTMLElement;
  readonly #options: MapViewOptions;
  readonly #renderer: WebGLRenderer<HTMLCanvasElement>;
  readonly #input: MapInput | null;
  readonly #listeners = new AbortController();
  readonly #resizes: ResizeObserver;
  readonly #reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  readonly #answers = new Set<ReturnType<typeof setTimeout>>();

  readonly #retries = new Retries();
  readonly #light: PixiMapLight;
  #picture: PixiPicture;
  readonly #grid: PixiGrid;
  readonly #ghostLayer = new Container({ alpha: GHOST_ALPHA });
  readonly #tokenLayer = new Container();
  /** Where the shapes are, by layer. */
  readonly #shapeLayers = { below: new Container(), above: new Container() };
  readonly #shapes = new Map<string, PixiShapes>();
  /** Only while the GM has painted something. */
  #fogMarks: PixiFogMarks | null = null;
  /** Everything on the map, from the bottom to the top. Its coordinates are those of the map. */
  readonly #world = new Container();
  readonly #tokenContext: TokenContext;
  readonly #tokens = new Map<string, PixiToken>();
  readonly #ghosts = new Map<string, PixiToken>();
  /** On the players' screen: when the tokens that fade in start to appear. */
  readonly #arrivals = new Map<string, number>();
  /** The same, for those that are no longer in the model. */
  #leaving: { readonly shape: PixiToken; readonly alpha: number; readonly start: number }[] = [];
  readonly #fogs = new FogQueue();

  #model = EMPTY_MAP;
  /** Only on the players' screen. */
  #next: NextMap | null = null;
  readonly #board = new TokenBoard(EMPTY_MAP, () => this.#hasMotion());
  #view: Size = { width: 0, height: 0 };
  #camera: Camera = { center: [0, 0], scale: 1 };
  #flight: { readonly from: Camera; readonly start: number; readonly duration: number } | null =
    null;
  /** What stays in view when the size changes. `null` after the user moved the camera. */
  #subject: Rect | "map" | null = "map";
  /** Of the pointer that drags, in the view: the map can move under it. */
  #dragPoint: Point | null = null;
  #request: number | null = null;
  /** The next frame must draw. Without it, it only tells the tools where the pointer is. */
  #isStale = false;
  readonly #pointer: ToolPointer;
  #isLost = false;
  /** What the last `onCameraChange` was about. */
  #reported: { readonly camera: Camera; readonly view: Size } | null = null;

  static async create(container: HTMLElement, options: MapViewOptions): Promise<PixiMapView> {
    const renderer = new WebGLRenderer<HTMLCanvasElement>();
    await renderer.init({ antialias: true, backgroundAlpha: 0, autoDensity: true });
    return new PixiMapView(container, options, renderer);
  }

  private constructor(
    container: HTMLElement,
    options: MapViewOptions,
    renderer: WebGLRenderer<HTMLCanvasElement>,
  ) {
    this.#container = container;
    this.#options = options;
    this.#renderer = renderer;
    this.canvas = renderer.canvas;
    this.#light = new PixiMapLight(renderer);
    this.#grid = new PixiGrid(this.#light);
    this.#picture = new PixiPicture(renderer, this.#light, this.#retries);
    this.#tokenContext = {
      renderer,
      images: new TokenImages(renderer, this.#retries),
      hasMotion: () => this.#hasMotion(),
      requestFrame: () => {
        this.#requestFrame();
      },
    };
    this.#world.addChild(
      this.#picture.container,
      this.#grid.mesh,
      this.#shapeLayers.below,
      this.#ghostLayer,
      this.#tokenLayer,
      this.#shapeLayers.above,
    );
    this.#setVisible(options.isInteractive);
    const { canvas } = this;
    // Otherwise it would take part in the size of the container that it follows.
    canvas.style.position = "absolute";
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    container.append(canvas);

    const { signal } = this.#listeners;
    canvas.addEventListener("webglcontextlost", () => (this.#isLost = true), { signal });
    canvas.addEventListener("webglcontextrestored", this.#restore, { signal });
    this.#pointer = new ToolPointer({
      toMap: (point) => toMap(this.camera, this.#view, point),
      isOnMap: (position) => this.#isOnMap(position),
      onDrag: (event) => options.onDrag !== undefined && options.onDrag(event) !== false,
      onPointerMove: (pointer) => options.onPointerMove?.(pointer),
      requestFlush: () => {
        this.#schedule();
      },
    });
    this.#input = options.isInteractive ? this.#listen() : null;
    this.#resizes = new ResizeObserver(() => {
      this.#resize();
    });
    this.#resizes.observe(container);
    this.#followPixelRatio();
    this.#resize();
  }

  update(model: MapModel): void {
    if (this.#isDisposed) return;
    if (!this.#options.isInteractive && model.image.source !== this.#model.image.source) {
      return this.#prepare(model);
    }
    this.#apply(model);
  }

  #apply(model: MapModel): void {
    const last = this.#model;
    const now = performance.now();
    this.#model = model;
    this.#board.update(model, now);
    const { image, grid, tokens, framing, light = null, fog = null } = model;
    const isOtherMap = image.source !== last.image.source;
    if (isOtherMap && this.#options.isInteractive) this.#loadPicture();
    const isResized = image.width !== last.image.width || image.height !== last.image.height;
    if (isResized) this.#picture.resize(image);
    if (isOtherMap || isResized) {
      // Its positions were on the old one.
      if (this.#pointer.cancel()) this.#input?.cancelDrag();
      if (this.#isDisposed) return;
    }
    const isNewPlace = isOtherMap || isResized;
    if (framing === undefined) {
      if (isNewPlace) this.fit();
    } else if (isNewPlace || !isSameRect(framing, last.framing)) {
      this.#subject = framing ?? "map";
      this.#frameSubject({ animate: !isNewPlace }, FRAMING_MS);
    }

    this.#light.setLight(light);
    const isGradual = !isNewPlace && !this.#options.isInteractive && this.#hasMotion() && !document.hidden; // prettier-ignore
    // With another basis, what was seen before can be no longer allowed.
    const canLinger = isGradual && fog?.basis === last.fog?.basis;
    this.#fogs.set(fog, now, isGradual ? GLIDE_MS : 0);
    if (!canLinger) this.#clearLeaving();
    this.#grid.mesh.visible = grid.isShown;
    this.#grid.update(image, grid);
    const gone = new Set(this.#tokens.keys());
    for (const token of tokens) {
      let shape = this.#tokens.get(token.id);
      if (!shape) {
        shape = new PixiToken(this.#tokenContext);
        this.#tokens.set(token.id, shape);
        this.#tokenLayer.addChild(shape.container);
        // Not before the place where it is.
        if (isGradual) this.#arrivals.set(token.id, this.#fogs.due ?? now);
      }
      shape.update(token, grid.size);
      gone.delete(token.id);
    }
    for (const id of gone) {
      const shape = this.#tokens.get(id);
      if (shape && canLinger) {
        this.#leaving.push({ shape, alpha: this.#alphaOf(id, now), start: now });
      } else {
        shape?.destroy();
      }
      this.#tokens.delete(id);
      this.#arrivals.delete(id);
    }
    this.#followDrag();
    this.#requestFrame();
  }

  fit(options?: CameraOptions): void {
    this.#subject = "map";
    this.#frameSubject(options);
  }

  showRect(rect: Rect, options?: CameraOptions): void {
    this.#subject = rect;
    this.#frameSubject(options);
  }

  centerOn(center: Point, options?: CameraOptions): void {
    this.#aim(limitCamera({ ...this.#camera, center }, this.#view, this.#model.image), options);
  }

  zoomIn(options?: CameraOptions): void {
    this.#zoomStep(ZOOM_STEP, options);
  }

  zoomOut(options?: CameraOptions): void {
    this.#zoomStep(1 / ZOOM_STEP, options);
  }

  panBy(dx: number, dy: number, options?: CameraOptions): void {
    this.#aim(panBy(this.#camera, this.#view, this.#model.image, dx, dy), options);
  }

  get camera(): Camera {
    return this.#cameraAt(performance.now());
  }

  get visibleRect(): Rect {
    return visibleRect(this.camera, this.#view, this.#model.image);
  }

  toClient(point: Point): Point {
    const { left, top } = this.canvas.getBoundingClientRect();
    const [x, y] = toScreen(this.camera, this.#view, point);
    return [left + x, top + y];
  }

  fromClient([x, y]: Point): Point {
    const { left, top } = this.canvas.getBoundingClientRect();
    return toMap(this.camera, this.#view, [x - left, y - top]);
  }

  draw(owner: string, shapes: readonly MapShape[], layer: ShapeLayer = "below"): void {
    if (this.#isDisposed) return;
    let drawing = this.#shapes.get(owner);
    if (shapes.length === 0) {
      if (!drawing) return;
      drawing.destroy();
      this.#shapes.delete(owner);
    } else {
      if (!drawing) {
        drawing = new PixiShapes();
        this.#shapes.set(owner, drawing);
      }
      if (drawing.container.parent !== this.#shapeLayers[layer]) {
        this.#shapeLayers[layer].addChild(drawing.container);
      }
      drawing.update(shapes);
    }
    this.#requestFrame();
  }

  markFog(marks: FogMarks | null): void {
    if (this.#isDisposed) return;
    if (marks) {
      if (!this.#fogMarks) {
        this.#fogMarks = new PixiFogMarks();
        this.#shapeLayers.below.addChildAt(this.#fogMarks.mesh, 0);
      }
      this.#fogMarks.update(marks);
    } else {
      this.#fogMarks?.destroy();
      this.#fogMarks = null;
    }
    this.#requestFrame();
  }

  setCursor(cursor: string | null): void {
    this.#input?.setCursor(cursor);
  }

  retryImages(): void {
    this.#retries.retryNow();
  }

  holdPan(isHeld: boolean, holder?: string): void {
    this.#input?.holdPan(isHeld, holder);
  }

  cancelDrag(): boolean {
    this.#input?.cancelDrag();
    return this.#pointer.cancel() || this.#endDrag();
  }

  dispose(): void {
    if (this.#isDisposed) return;
    this.#pointer.cancel();
    if (this.#request !== null) cancelAnimationFrame(this.#request);
    for (const timer of this.#answers) clearTimeout(timer);
    this.#listeners.abort();
    this.#input?.dispose();
    this.#resizes.disconnect();
    this.#dropNext();
    this.#destroyTokens();
    this.#picture.clear();
    this.#grid.destroy();
    for (const drawing of this.#shapes.values()) drawing.destroy();
    this.#shapes.clear();
    this.#fogMarks?.destroy();
    this.#world.destroy({ children: true });
    this.#light.destroy();
    this.#renderer.destroy({ removeView: true });
  }

  get #isDisposed(): boolean {
    return this.#listeners.signal.aborted;
  }

  // Camera

  /** Without the animation: `#camera` is where it goes, and the calls in the meantime start there. */
  #aim(camera: Camera, { animate = false }: CameraOptions = {}, duration = FLIGHT_MS): void {
    // Without a size there is nothing to move, and what to show is still to be framed.
    if (this.#view.width === 0) return;
    const now = performance.now();
    const from = this.#cameraAt(now);
    this.#camera = camera;
    this.#subject = null;
    this.#flight = animate && this.#hasMotion() ? { from, start: now, duration } : null;
    this.#followDrag();
    this.#requestFrame();
  }

  #cameraAt(now: number): Camera {
    const flight = this.#flight;
    if (!flight) return this.#camera;
    return between(flight.from, this.#camera, easeOut(now - flight.start, flight.duration));
  }

  #frameSubject(options?: CameraOptions, duration?: number): void {
    const subject = this.#subject;
    const { image } = this.#model;
    if (subject === null || this.#view.width === 0) return;
    const rect = subject === "map" ? { x: 0, y: 0, ...image } : subject;
    this.#aim(fitRect(rect, this.#view, image), options, duration);
    this.#subject = subject;
  }

  #zoomStep(factor: number, options?: CameraOptions): void {
    const center: Point = [this.#view.width / 2, this.#view.height / 2];
    this.#aim(zoomAt(this.#camera, this.#view, this.#model.image, center, factor), options);
  }

  #resize(): void {
    const { clientWidth: width, clientHeight: height } = this.#container;
    if (width === 0 || height === 0) return;
    const subject = this.#subject;
    this.#view = { width, height };
    this.#renderer.resize(width, height, window.devicePixelRatio);
    this.#aim(limitCamera(this.camera, this.#view, this.#model.image));
    this.#subject = subject;
    this.#frameSubject();
    // The new size empties the canvas, which would flash until the next frame.
    this.#draw(performance.now());
  }

  /** A window can go to a screen with another density and keep its size. */
  #followPixelRatio(): void {
    const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    const { signal } = this.#listeners;
    query.addEventListener(
      "change",
      () => {
        this.#resize();
        this.#followPixelRatio();
      },
      { signal, once: true },
    );
  }

  // Pointers

  #listen(): MapInput {
    const mapPoint = (point: Point) => toMap(this.camera, this.#view, point);
    const report = (point: Point, source: MouseEvent): MapPointerEvent => {
      const { image, grid } = this.#model;
      const position = mapPoint(point);
      const isInside = this.#isOnMap(position);
      return {
        tokenId: this.#board.tokenAt(position, performance.now())?.id ?? null,
        position: isInside ? position : null,
        square: isInside ? squareAt(position, image, grid) : null,
        source,
      };
    };
    return new MapInput(this.canvas, {
      canDrag: (point) =>
        this.#board.tokenAt(mapPoint(point), performance.now())?.isDraggable ?? false,
      startDrag: (point) => {
        const now = performance.now();
        const token = this.#board.tokenAt(mapPoint(point), now);
        if (!token || !this.#board.startDrag(token.id, mapPoint(point), now)) return false;
        this.#dragPoint = point;
        return true;
      },
      drag: (point) => {
        this.#dragPoint = point;
        this.#followDrag();
        this.#requestFrame();
      },
      drop: (point, isFree) => {
        this.#dragPoint = point;
        this.#followDrag();
        const drop = this.#board.drop(isFree, performance.now());
        this.#dragPoint = null;
        this.#requestFrame();
        if (drop) this.#ask(drop);
      },
      cancelDrag: () => this.#endDrag(),
      startDraw: (point, event) => this.#pointer.start(point, event),
      draw: (point, event) => {
        this.#pointer.move(point, event);
      },
      endDraw: (point, event) => {
        this.#pointer.end(point, event);
      },
      cancelDraw: () => {
        this.#pointer.cancel();
      },
      hover: (point, event) => {
        this.#pointer.hover(point, event);
      },
      pan: (dx, dy) => {
        this.#stopFlight();
        this.panBy(dx, dy);
      },
      zoom: (anchor, factor) => {
        this.#stopFlight();
        this.#aim(zoomAt(this.#camera, this.#view, this.#model.image, anchor, factor));
      },
      click: (point, event) => this.#options.onClick?.(report(point, event)),
      doubleClick: (point, event) => this.#options.onDoubleClick?.(report(point, event)),
      contextMenu: (point, event) => this.#options.onContextMenu?.(report(point, event)),
    });
  }

  #isOnMap([x, y]: Point): boolean {
    const { width, height } = this.#model.image;
    return x >= 0 && y >= 0 && x <= width && y <= height;
  }

  /** The hand takes the map where it is, not where it was going. */
  #stopFlight(): void {
    this.#camera = this.camera;
    this.#flight = null;
  }

  #followDrag(): void {
    if (this.#dragPoint) this.#board.dragTo(toMap(this.camera, this.#view, this.#dragPoint));
  }

  #endDrag(): boolean {
    this.#dragPoint = null;
    this.#requestFrame();
    return this.#board.cancelDrag(performance.now());
  }

  /** Lets the owner of the model decide about a drop. */
  #ask(drop: Drop): void {
    const giveBack = () => {
      if (this.#isDisposed) return;
      this.#board.giveBack(drop, performance.now());
      this.#requestFrame();
    };
    const wait = () => {
      if (this.#isDisposed) return;
      drop.isAwaited = false;
      const timer = setTimeout(() => {
        this.#answers.delete(timer);
        giveBack();
      }, ANSWER_MS);
      this.#answers.add(timer);
    };
    const answer = this.#options.onTokensMove?.(drop.moves);
    if (answer) {
      drop.isAwaited = true;
      answer.then(wait, giveBack);
    } else {
      wait();
    }
  }

  // Drawing

  #hasMotion(): boolean {
    return !this.#reducedMotion.matches;
  }

  #requestFrame(): void {
    this.#isStale = true;
    this.#schedule();
  }

  #schedule(): void {
    if (this.#isDisposed) return;
    this.#request ??= requestAnimationFrame((now) => {
      // While `#request` is still there, what the tools draw in answer is in this frame.
      try {
        this.#pointer.flush(this.#input?.isPressed ?? false);
      } finally {
        this.#request = null;
      }
      if (this.#isStale && !this.#isDisposed) this.#draw(now);
    });
  }

  #draw(time: number): void {
    this.#isStale = false;
    // The time of a frame is that of its start, so it can come before what happened just now.
    const now = Math.max(time, performance.now());
    if (this.#isLost || this.#view.width === 0) return;
    const camera = this.#cameraAt(now);
    if (this.#flight && now >= this.#flight.start + this.#flight.duration) this.#flight = null;
    const [x, y] = toScreen(camera, this.#view, [0, 0]);
    this.#world.position.set(x, y);
    this.#world.scale.set(camera.scale);
    const { resolution } = this.#renderer;
    this.#grid.setScale(camera.scale * resolution, resolution);
    this.#fogMarks?.place(this.#model.image, camera.scale * resolution, resolution);
    for (const drawing of this.#shapes.values()) drawing.setScale(camera.scale, resolution);
    const isMoving = this.#placeTokens(now);
    const { width, height } = this.canvas;
    this.#light.setFog(this.#fogs.at(now));
    this.#light.prepare({
      x: x * resolution,
      y: y * resolution,
      scale: camera.scale * resolution,
      width,
      height,
    });
    this.#renderer.render({ container: this.#world });
    if (isMoving || this.#flight || this.#fogs.due !== null) this.#requestFrame();
    this.#reportCamera(camera);
  }

  #reportCamera(camera: Camera): void {
    const last = this.#reported;
    // Before the first model the caller does not have the view yet.
    if (this.#model === EMPTY_MAP) return;
    if (
      last?.view === this.#view &&
      last.camera.scale === camera.scale &&
      last.camera.center[0] === camera.center[0] &&
      last.camera.center[1] === camera.center[1]
    ) {
      return;
    }
    this.#reported = { camera, view: this.#view };
    this.#options.onCameraChange?.(camera);
  }

  #placeTokens(now: number): boolean {
    this.#followDrag();
    let isMoving = this.#board.isMoving(now);
    const { ghosts } = this.#board;
    const positions = this.#board.positions(now);
    for (const [index, [id, position]] of [...positions].entries()) {
      const shape = this.#tokens.get(id);
      if (!shape) continue;
      // The dragged tokens pass over the others.
      shape.container.zIndex = ghosts.has(id) ? index + positions.size : index;
      shape.container.position.set(...position);
      shape.container.alpha = this.#alphaOf(id, now);
      if (shape.container.alpha === 1) this.#arrivals.delete(id);
      else isMoving = true;
      isMoving = shape.animate(now) || isMoving;
    }
    for (const token of this.#model.tokens) {
      const place = ghosts.get(token.id);
      let ghost = this.#ghosts.get(token.id);
      if (!place) continue;
      if (!ghost) {
        ghost = new PixiToken(this.#tokenContext);
        this.#ghosts.set(token.id, ghost);
        this.#ghostLayer.addChild(ghost.container);
      }
      ghost.update(token, this.#model.grid.size);
      ghost.container.position.set(...place);
      isMoving = ghost.animate(now) || isMoving;
    }
    for (const [id, ghost] of this.#ghosts) {
      if (ghosts.has(id)) continue;
      ghost.destroy();
      this.#ghosts.delete(id);
    }
    for (const { shape, alpha, start } of this.#leaving) {
      shape.container.alpha = alpha * (1 - Math.min((now - start) / TOKEN_FADE_MS, 1));
      if (shape.container.alpha === 0) shape.destroy();
      else isMoving = true;
    }
    this.#leaving = this.#leaving.filter(({ start }) => now < start + TOKEN_FADE_MS);
    return isMoving;
  }

  #alphaOf(id: string, now: number): number {
    const start = this.#arrivals.get(id) ?? -Infinity;
    return Math.min(Math.max((now - start) / TOKEN_FADE_MS, 0), 1);
  }

  #clearLeaving(): void {
    for (const { shape } of this.#leaving.splice(0)) shape.destroy();
  }

  #loadPicture(): void {
    const { image } = this.#model;
    const onFailure = (error: unknown) => this.#options.onImageError?.(error);
    this.#picture.load(image.source, image, onFailure).then((isShown) => {
      if (!isShown) return;
      // The size can have been corrected while the image was loading.
      this.#picture.resize(this.#model.image);
      this.#draw(performance.now());
      this.#options.onImageShown?.();
    }, onFailure);
  }

  /**
   * Loads another map. What was there goes at once: nothing tells any more what the players can see of it.
   */
  #prepare(model: MapModel): void {
    const { image, tokens } = model;
    if (this.#next?.model.image.source !== image.source) {
      this.#empty();
      const picture = new PixiPicture(this.#renderer, this.#light, this.#retries);
      const next: NextMap = { model, picture, images: [] };
      this.#next = next;
      this.#options.onImageLoading?.();
      const onFailure = (error: unknown) => this.#options.onImageError?.(error);
      picture.load(image.source, image, onFailure).then((isComplete) => {
        if (isComplete && this.#next === next) this.#showNext(next);
      }, onFailure);
    }
    const next = this.#next;
    if (!next) return;
    next.model = model;
    const old = next.images;
    next.images = tokens.flatMap((token) =>
      token.image === null ? [] : [this.#tokenContext.images.use(token.image)],
    );
    for (const use of old) use.release();
  }

  #showNext({ model, picture, images }: NextMap): void {
    this.#next = null;
    this.#picture.clear();
    this.#picture.container.destroy();
    this.#picture = picture;
    this.#world.addChildAt(picture.container, 0);
    this.#setVisible(true);
    // Its size can have been corrected while it was loading.
    picture.resize(model.image);
    this.#apply(model);
    for (const use of images) use.release();
    this.#draw(performance.now());
    if (this.#hasMotion() && !document.hidden) {
      this.canvas.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: MAP_FADE_MS,
        easing: "ease-in-out",
      });
    }
    this.#options.onImageShown?.();
  }

  /** As before the first map, on the screen too. */
  #empty(): void {
    this.#dropNext();
    this.#destroyTokens();
    this.#picture.clear();
    this.#setVisible(false);
    this.#model = EMPTY_MAP;
    const now = performance.now();
    this.#board.update(EMPTY_MAP, now);
    this.#fogs.set(null, now, 0);
  }

  /** PixiJS does not even clear the canvas for a container that is not visible, so the canvas is hidden too. */
  #setVisible(isVisible: boolean): void {
    this.#world.visible = isVisible;
    this.canvas.style.visibility = isVisible ? "visible" : "hidden";
  }

  #dropNext(): void {
    const next = this.#next;
    if (!next) return;
    this.#next = null;
    next.picture.clear();
    next.picture.container.destroy();
    for (const use of next.images) use.release();
  }

  #destroyTokens(): void {
    for (const shapes of [this.#tokens, this.#ghosts]) {
      for (const shape of shapes.values()) shape.destroy();
      shapes.clear();
    }
    this.#arrivals.clear();
    this.#clearLeaving();
  }

  /** The browser took the graphics memory away, and the bitmaps copied there are closed. */
  readonly #restore = () => {
    this.#isLost = false;
    this.#light.invalidate();
    const wanted = this.#next?.model ?? this.#model;
    if (!this.#options.isInteractive) {
      this.#empty();
      if (wanted !== EMPTY_MAP) this.#prepare(wanted);
      return;
    }
    this.#destroyTokens();
    this.#loadPicture();
    this.update(wanted);
  };
}
