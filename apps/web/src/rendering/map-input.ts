import { distance, type Point } from "@lucerna/engine";

/** What the gestures do. Positions are in pixels of the page, from the top left of the canvas. */
export interface MapGestures {
  /** Returns false if there is nothing to drag there. */
  startDrag(point: Point): boolean;
  drag(point: Point): void;
  drop(point: Point, isFree: boolean): void;
  cancelDrag(): boolean;
  /** The active tool comes before the map. Returns false if it does not want the drag. */
  startDraw(point: Point, event: PointerEvent): boolean;
  draw(point: Point, event: PointerEvent): void;
  endDraw(point: Point, event: PointerEvent): void;
  cancelDraw(): void;
  /** A mouse or a pen moved, pressed or not, except during a `draw`. `null` when it left. */
  hover(point: Point | null, event: PointerEvent): void;
  canDrag(point: Point): boolean;
  pan(dx: number, dy: number): void;
  zoom(anchor: Point, factor: number): void;
  click(point: Point, event: MouseEvent): void;
  doubleClick(point: Point, event: MouseEvent): void;
  contextMenu(point: Point, event: MouseEvent): void;
}

type Mode = "press" | "pan" | "pinch" | "drag" | "draw";

interface Pointer {
  readonly isTouch: boolean;
  readonly start: Point;
  last: Point;
}

const MAIN_BUTTON = 0;
const MIDDLE_BUTTON = 1;
/** How far a pointer moves before a click becomes a drag. A finger is less steady. */
const DRAG_DISTANCE = { mouse: 4, touch: 10 } as const;

/** Events of one wheel gesture follow each other faster than this. */
const WHEEL_PAUSE_MS = 250;
/** `wheelDelta` of one notch of a mouse wheel, in every browser. */
const WHEEL_NOTCH = 120;
/** Pixels for each unit of `deltaMode`: pixels, lines and pages. */
const DELTA_PIXELS = [1, 33, 400] as const;

type WheelData = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "shiftKey"> & {
  readonly wheelDeltaY?: number;
};
export type WheelDevice = "wheel" | "touchpad";

/**
 * Browsers do not tell a wheel from two fingers on a touchpad. Only a wheel scrolls by lines or by
 * whole notches, and only up and down.
 */
export function wheelDevice({ deltaMode, deltaX, wheelDeltaY = 0 }: WheelData): WheelDevice {
  const isNotch = deltaX === 0 && wheelDeltaY !== 0 && wheelDeltaY % WHEEL_NOTCH === 0;
  return deltaMode !== 0 || isNotch ? "wheel" : "touchpad";
}

/** A wheel zooms, as a pinch, which arrives with the control key. Two fingers or shift pan. */
export function readWheel(
  event: WheelData,
  device: WheelDevice,
): { zoom: number } | { dx: number; dy: number } {
  // Firefox changes the other values to pixels unless the mode is read first.
  const unit = DELTA_PIXELS[event.deltaMode] ?? 1;
  const dx = event.deltaX * unit;
  const dy = event.deltaY * unit;
  if (event.ctrlKey || (device === "wheel" && !event.shiftKey)) {
    const speed = device === "wheel" ? 0.0015 : 0.01;
    return { zoom: Math.exp(-Math.max(-0.5, Math.min(0.5, dy * speed))) };
  }
  // Some browsers turn the wheel by themselves when shift is pressed.
  return device === "wheel" && dx === 0 ? { dx: dy, dy: 0 } : { dx, dy };
}

/** Turns the events of a canvas into gestures. It knows nothing of the map. */
export class MapInput {
  readonly #canvas: HTMLCanvasElement;
  readonly #gestures: MapGestures;
  readonly #listeners = new AbortController();
  readonly #pointers = new Map<number, Pointer>();
  #mode: Mode | null = null;
  /** Who asked that the main button pans. */
  readonly #panHolders = new Set<string>();
  #toolCursor: string | null = null;
  #wheel: { device: WheelDevice; time: number } | null = null;

  constructor(canvas: HTMLCanvasElement, gestures: MapGestures) {
    this.#canvas = canvas;
    this.#gestures = gestures;
    canvas.style.touchAction = "none";
    const { signal } = this.#listeners;
    canvas.addEventListener("pointerdown", this.#press, { signal });
    canvas.addEventListener("pointermove", this.#move, { signal });
    canvas.addEventListener("pointerup", this.#release, { signal });
    canvas.addEventListener("pointercancel", this.#lose, { signal });
    canvas.addEventListener("lostpointercapture", this.#lose, { signal });
    canvas.addEventListener("pointerleave", (event) => gestures.hover(null, event), { signal });
    window.addEventListener("blur", () => this.#interrupt(), { signal });
    // Before the shortcuts of the page, where Escape does other things.
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key === "Escape" && this.#interrupt()) event.preventDefault();
      },
      { signal, capture: true },
    );
    canvas.addEventListener("wheel", this.#scroll, { signal, passive: false });
    canvas.addEventListener("contextmenu", this.#openMenu, { signal });
    canvas.addEventListener(
      "dblclick",
      (event) => {
        if (!this.#isPanHeld) gestures.doubleClick(this.#pointOf(event), event);
      },
      { signal },
    );
    // Otherwise the middle button starts the automatic scrolling of some systems.
    canvas.addEventListener(
      "mousedown",
      (event) => {
        if (event.button === MIDDLE_BUTTON) event.preventDefault();
      },
      { signal },
    );
  }

  holdPan(isHeld: boolean, holder = ""): void {
    if (isHeld) this.#panHolders.add(holder);
    else this.#panHolders.delete(holder);
    this.#showCursor();
  }

  setCursor(cursor: string | null): void {
    this.#toolCursor = cursor;
    this.#showCursor();
  }

  get isPressed(): boolean {
    return this.#mode !== null;
  }

  /** The pointer has nothing more to do until it is pressed again. */
  cancelDrag(): void {
    if (this.#mode === "drag" || this.#mode === "draw") this.#reset();
  }

  get #isPanHeld(): boolean {
    return this.#panHolders.size > 0;
  }

  /** Returns false if nothing is dragged or drawn. */
  #interrupt(): boolean {
    const mode = this.#mode;
    if (mode !== "drag" && mode !== "draw") return false;
    this.#reset();
    if (mode === "drag") this.#gestures.cancelDrag();
    else this.#gestures.cancelDraw();
    return true;
  }

  dispose(): void {
    this.#listeners.abort();
  }

  readonly #press = (event: PointerEvent) => {
    const point = this.#pointOf(event);
    const isTouch = event.pointerType === "touch";
    const [first] = this.#pointers.values();
    const isSecondFinger =
      isTouch && first?.isTouch === true && this.#pointers.size === 1 && this.#mode !== "drag";
    if (this.#pointers.size > 0 && !isSecondFinger) return;
    if (event.button !== MAIN_BUTTON && event.button !== MIDDLE_BUTTON) return;
    if (isSecondFinger) {
      const isDrawing = this.#mode === "draw";
      this.#mode = "pinch";
      if (isDrawing) this.#gestures.cancelDraw();
    } else this.#mode = event.button === MIDDLE_BUTTON || this.#isPanHeld ? "pan" : "press";
    this.#pointers.set(event.pointerId, { isTouch, start: point, last: point });
    this.#canvas.setPointerCapture(event.pointerId);
    this.#showCursor();
  };

  readonly #move = (event: PointerEvent) => {
    const point = this.#pointOf(event);
    const pointer = this.#pointers.get(event.pointerId);
    // After Escape the button can still be down.
    const isFree = this.#pointers.size === 0 && event.buttons === 0;
    if (event.pointerType !== "touch" && (pointer ? this.#mode !== "draw" : isFree)) {
      this.#gestures.hover(point, event);
    }
    if (!pointer) {
      if (this.#pointers.size === 0) this.#showCursor(point);
      return;
    }
    if (this.#mode === "press") {
      const limit = DRAG_DISTANCE[event.pointerType === "touch" ? "touch" : "mouse"];
      if (distance(pointer.start, point) < limit) return;
      // Before it is told, because the tool can cancel it at once.
      this.#mode = "draw";
      if (!this.#gestures.startDraw(pointer.start, event)) {
        this.#mode = this.#gestures.startDrag(pointer.start) ? "drag" : "pan";
      }
      this.#showCursor();
    }
    if (this.#mode === "draw") this.#gestures.draw(point, event);
    if (this.#mode === "drag") this.#gestures.drag(point);
    if (this.#mode === "pan") {
      this.#gestures.pan(pointer.last[0] - point[0], pointer.last[1] - point[1]);
    }
    if (this.#mode === "pinch") this.#pinch(event.pointerId, pointer.last, point);
    pointer.last = point;
  };

  #pinch(id: number, from: Point, to: Point): void {
    const other = [...this.#pointers].find(([otherId]) => otherId !== id)?.[1].last;
    if (!other) return;
    this.#gestures.pan((from[0] - to[0]) / 2, (from[1] - to[1]) / 2);
    const before = distance(from, other);
    const after = distance(to, other);
    if (before === 0 || after === 0) return;
    this.#gestures.zoom([(to[0] + other[0]) / 2, (to[1] + other[1]) / 2], after / before);
  }

  readonly #release = (event: PointerEvent) => {
    if (!this.#pointers.delete(event.pointerId)) return;
    const point = this.#pointOf(event);
    const mode = this.#mode;
    // The finger that stays down after a pinch goes on moving the map.
    this.#mode = this.#pointers.size > 0 ? "pan" : null;
    if (mode === "drag") this.#gestures.drop(point, event.shiftKey);
    if (mode === "draw") this.#gestures.endDraw(point, event);
    if (mode === "press") this.#gestures.click(point, event);
    if (event.pointerType !== "touch") this.#gestures.hover(point, event);
    this.#showCursor(point);
  };

  /** The browser took the pointer away. After a normal release there is nothing left to do. */
  readonly #lose = (event: PointerEvent) => {
    if (!this.#pointers.delete(event.pointerId)) return;
    if (this.#mode === "drag") this.#gestures.cancelDrag();
    if (this.#mode === "draw") this.#gestures.cancelDraw();
    this.#mode = this.#pointers.size > 0 ? "pan" : null;
    this.#showCursor();
  };

  readonly #scroll = (event: WheelEvent) => {
    event.preventDefault();
    const last = this.#wheel;
    // The first event of a gesture decides, because two fingers can move by one notch by chance.
    const isGoingOn = last !== null && event.timeStamp - last.time < WHEEL_PAUSE_MS;
    const device = isGoingOn ? last.device : wheelDevice(event);
    this.#wheel = { device, time: event.timeStamp };
    const action = readWheel(event, device);
    if ("zoom" in action) this.#gestures.zoom(this.#pointOf(event), action.zoom);
    else this.#gestures.pan(action.dx, action.dy);
  };

  readonly #openMenu = (event: MouseEvent) => {
    event.preventDefault();
    if (this.#mode !== null && this.#mode !== "press") return;
    // A long press with a finger opens the menu too, and then it is not a click.
    this.#reset();
    this.#gestures.contextMenu(this.#pointOf(event), event);
  };

  #reset(): void {
    this.#pointers.clear();
    this.#mode = null;
    this.#showCursor();
  }

  #showCursor(point?: Point): void {
    const isHolding = this.#mode === "pan" || this.#mode === "drag";
    let cursor = this.#toolCursor;
    if (isHolding) cursor = "grabbing";
    else if (this.#isPanHeld) cursor = "grab";
    this.#canvas.style.cursor =
      cursor ?? (point && this.#gestures.canDrag(point) ? "grab" : "default");
  }

  #pointOf({ clientX, clientY }: MouseEvent): Point {
    const { left, top } = this.#canvas.getBoundingClientRect();
    return [clientX - left, clientY - top];
  }
}
