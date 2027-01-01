import type { Point } from "@lucerna/engine";

/** The pointer on the map, when a tool follows it. */
export interface MapPointer {
  /** In pixels of the map image. */
  readonly position: Point;
  readonly pointerType: "mouse" | "touch" | "pen";
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  /** Also the command key of a Mac. */
  readonly ctrlKey: boolean;
}

/**
 * A drag made with a tool. After a `start` there is always one `end` or one `cancelled`, and nothing
 * follows it. Positions can be beyond the borders of the map.
 */
export interface MapDragEvent extends MapPointer {
  /** `move` comes at most once for each frame, also when the map moves under a still pointer. */
  readonly phase: "start" | "move" | "end" | "cancelled";
  /** Where the pointer was pressed. */
  readonly start: Point;
}

interface Outside {
  /** From the view to the map, now. */
  readonly toMap: (point: Point) => Point;
  readonly isOnMap: (position: Point) => boolean;
  /** Returns false at the start to leave the drag to the map. */
  readonly onDrag: (event: MapDragEvent) => boolean;
  readonly onPointerMove: (pointer: MapPointer | null) => void;
  /** Something is to be told with `flush`, in the next frame. */
  readonly requestFlush: () => void;
}

type Keys = Omit<MapPointer, "position">;
/** Points are in pixels of the view, because the map can move under them. */
interface Tracked {
  point: Point;
  keys: Keys;
  /** What was last told. */
  told: MapPointer | null;
}

/** What the tools are told of the pointer: each position once, and each drag until its end. */
export class ToolPointer {
  readonly #outside: Outside;
  #drag: (Tracked & { readonly start: Point }) | null = null;
  #hover: Tracked | null = null;
  #isHoverTold = false;

  constructor(outside: Outside) {
    this.#outside = outside;
  }

  start(point: Point, event: PointerEvent): boolean {
    const start = this.#outside.toMap(point);
    const pointer = { position: start, ...keysOf(event) };
    const drag = { point, keys: keysOf(event), told: pointer, start };
    this.#drag = drag;
    const isTaken = this.#outside.onDrag({ phase: "start", start, ...pointer });
    if (!isTaken && this.#drag === drag) this.#drag = null;
    return isTaken;
  }

  move(point: Point, event: PointerEvent): void {
    if (!this.#drag) return;
    this.#drag.point = point;
    this.#drag.keys = keysOf(event);
    this.#outside.requestFlush();
  }

  end(point: Point, event: PointerEvent): void {
    if (!this.#drag) return;
    this.#drag.point = point;
    this.#drag.keys = keysOf(event);
    this.#finish("end");
  }

  /** Returns false if there is no drag. */
  cancel(): boolean {
    if (!this.#drag) return false;
    this.#finish("cancelled");
    return true;
  }

  /** The pointer over the view, or null when it left. */
  hover(point: Point | null, event: PointerEvent): void {
    this.#hover = point && { point, keys: keysOf(event), told: this.#hover?.told ?? null };
    this.#outside.requestFlush();
  }

  /** To be called once for each frame, before drawing. */
  flush(isPressed: boolean): void {
    const { toMap, isOnMap, onDrag, onPointerMove } = this.#outside;
    const drag = this.#drag;
    if (drag) {
      const pointer = { position: toMap(drag.point), ...drag.keys };
      if (isSame(pointer, drag.told)) return;
      drag.told = pointer;
      onDrag({ phase: "move", start: drag.start, ...pointer });
      return;
    }
    if (isPressed) return;
    const hover = this.#hover;
    const position = hover && toMap(hover.point);
    if (!hover || !position || !isOnMap(position)) {
      if (hover) hover.told = null;
      if (!this.#isHoverTold) return;
      this.#isHoverTold = false;
      onPointerMove(null);
      return;
    }
    const pointer = { position, ...hover.keys };
    if (isSame(pointer, hover.told)) return;
    hover.told = pointer;
    this.#isHoverTold = true;
    onPointerMove(pointer);
  }

  #finish(phase: "end" | "cancelled"): void {
    const drag = this.#drag;
    if (!drag) return;
    // First, so that what the tool does in answer cannot end it again.
    this.#drag = null;
    const position = this.#outside.toMap(drag.point);
    this.#outside.onDrag({ phase, start: drag.start, position, ...drag.keys });
  }
}

function keysOf({ pointerType, shiftKey, altKey, ctrlKey, metaKey }: PointerEvent): Keys {
  return {
    pointerType: pointerType === "touch" || pointerType === "pen" ? pointerType : "mouse",
    shiftKey,
    altKey,
    ctrlKey: ctrlKey || metaKey,
  };
}

function isSame(a: MapPointer, b: MapPointer | null): boolean {
  return (
    b !== null &&
    a.position[0] === b.position[0] &&
    a.position[1] === b.position[1] &&
    a.shiftKey === b.shiftKey &&
    a.altKey === b.altKey &&
    a.ctrlKey === b.ctrlKey
  );
}
