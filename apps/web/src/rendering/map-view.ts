import type { Point } from "@lucerna/engine";
import type { Camera, Rect, Size } from "./camera.ts";
import type { Area, LightDrawing } from "./map-renderer.ts";
import type { MapShape } from "./shapes.ts";
import type { Square, SquareGrid } from "./squares.ts";
import type { MapDragEvent, MapPointer } from "./tool-pointer.ts";

export type { MapDragEvent, MapPointer, MapShape };

/** An address, or a file that is already in the browser. */
export type ImageSource = string | Blob;

/** All positions and lengths are in pixels of the map image, whatever the grid. */
export interface MapModel {
  /** Another `source` is another map: it is shown whole, and nothing moves there from the old one. */
  readonly image: Size & { readonly source: ImageSource };
  readonly grid: SquareGrid & { readonly isShown: boolean };
  readonly tokens: readonly MapToken[];
  /**
   * What to keep in view: a rectangle, or null for the whole map. A change on the same map moves the
   * camera there. Without it, the camera is left to the user.
   */
  readonly framing?: Rect | null;
  /**
   * Shown on the image, under the grid. Without fog darkness is a shade, as the viewer sees all. Without light
   * the image is as it is. Keep the same objects for the lights and zones that did not change.
   */
  readonly light?: MapLight | null;
  /** What is not seen is black, under the tokens. Without it the whole map appears. */
  readonly fog?: MapFog | null;
}

/** Each place is as the first of these says: covered, seen by a view, explored, black. */
export interface MapFog {
  /** Keep the same objects for those that did not change. */
  readonly views: readonly FogView[];
  /** Null if nothing is explored or covered. Keep the same object if it did not change. */
  readonly cells: FogCells | null;
  /**
   * The same object as in the last fog if only the characters moved since. Then the new fog waits for their tokens
   * to arrive. Any other change is shown at once, as what was seen before can be no longer allowed.
   */
  readonly basis: object;
}

/** What one character has in front of it: it sees the lit part of `sight`, and all of `darkvision`. */
export interface FogView {
  readonly sight: Area;
  /** A part of `sight`. In gray where it is dark. */
  readonly darkvision: Area;
  /** At a lower intensity than the others. */
  readonly isDimmed: boolean;
}

/** Masks of square cells over the image, from its top left corner. One bit each, row by row, the highest first. */
export interface FogCells {
  readonly cellSize: number;
  readonly columns: number;
  readonly rows: number;
  readonly explored: Uint8Array;
  readonly covered?: Uint8Array | undefined;
}

/** What the GM painted, as a pattern over the map that the GM sees. */
export interface FogMarks {
  /** `explored` has the places revealed. Another object is drawn again. */
  readonly cells: FogCells;
  /** To be followed while painting. Otherwise it leaves the map easier to read. */
  readonly isStrong: boolean;
}

export interface MapLight extends LightDrawing {
  /** Outlines of the zones where the ambient light does not apply. They can cross themselves. */
  readonly indoor: readonly (readonly Point[])[];
}

export interface MapToken {
  readonly id: string;
  /** Center of the token. */
  readonly position: Point;
  /** Side in squares. */
  readonly size: number;
  /** Shown in a circle. Without it, or if it cannot be loaded, the initials of the name appear. */
  readonly image: ImageSource | null;
  readonly name: string;
  /** A valid CSS color: any other makes `update` throw. */
  readonly color: string;
  readonly isDraggable: boolean;
  readonly isSelected: boolean;
  /** Has the keyboard focus. */
  readonly isFocused: boolean;
  /** Only the looks: a token that the viewer must not know about does not belong in the model. */
  readonly isHidden: boolean;
  /** Marked with a crossed eye: the viewer sees it, but the players do not. */
  readonly isUnseen?: boolean;
  /** It is the turn of its creature. Marked for the players. */
  readonly isActive?: boolean;
}

/** A place on the map or around it. */
export interface MapPointerEvent {
  readonly tokenId: string | null;
  /** `null` beyond the borders of the map, as `square`. */
  readonly position: Point | null;
  /** Counted from 0 at the top left. It is never beyond the last column and row. */
  readonly square: Square | null;
  /** The mouse or touch event, for the modifier keys and the position on the page. */
  readonly source: MouseEvent;
}

export interface TokenMove {
  readonly id: string;
  readonly position: Point;
}

export interface MapViewOptions {
  /**
   * `false` for the players' screen: pointers do nothing, and send no events. There the old map goes at
   * once when another one is given, which appears with all its tokens when its image is complete.
   */
  readonly isInteractive: boolean;
  readonly onClick?: (event: MapPointerEvent) => void;
  readonly onDoubleClick?: (event: MapPointerEvent) => void;
  readonly onContextMenu?: (event: MapPointerEvent) => void;
  /**
   * The main button or one finger drags, from any place. At the `start`, false leaves the drag to the
   * map, which moves a token or itself; otherwise the rest follows. A second finger, Escape, another
   * map, a lost pointer or a window without focus cancel it. Meanwhile the wheel zooms.
   */
  readonly onDrag?: (event: MapDragEvent) => boolean | void;
  /**
   * A mouse or a pen moved over the map with nothing pressed, or the map under it, at most once for each
   * frame. `null` when it left the map.
   */
  readonly onPointerMove?: (pointer: MapPointer | null) => void;
  /**
   * The user dropped tokens. They wait there for an `update` with their new positions. What ends the
   * wait without it, and sends them back:
   * - the next update, or one second, if nothing is returned;
   * - if a promise is returned, its rejection. Updates about something else are ignored until it is
   *   settled, then the rule above applies.
   *
   * A token dropped again while it waits stays in its last place until that move is settled.
   */
  readonly onTokensMove?: (moves: readonly TokenMove[]) => void | Promise<unknown>;
  /**
   * The view moved, zoomed or changed size, at most once for each frame. Use it to keep a menu placed
   * with `toClient` or a zoom level up to date.
   */
  readonly onCameraChange?: (camera: Camera) => void;
  /** Only on the players' screen: nothing is shown until the image of another map is complete. */
  readonly onImageLoading?: () => void;
  /** The map image is on the screen. */
  readonly onImageShown?: () => void;
  /** For each attempt. It goes on trying, less and less often, unless the server refuses. */
  readonly onImageError?: (error: unknown) => void;
}

export type ShapeLayer = "below" | "above";

export interface CameraOptions {
  /** Ignored if the system asks for reduced motion. */
  readonly animate?: boolean;
}

/**
 * A map that fills its container and follows its size. It draws only when something changes. While
 * the container has no size, the functions that move the camera do nothing, except `fit` and
 * `showRect`, which apply when it gets one.
 */
export interface MapView {
  readonly canvas: HTMLCanvasElement;
  /** Shows a model. Cheap if little changed. A drag in progress goes on. */
  update(model: MapModel): void;

  /** The whole map. This and `showRect` last when the container changes size. */
  fit(options?: CameraOptions): void;
  showRect(rect: Rect, options?: CameraOptions): void;
  centerOn(point: Point, options?: CameraOptions): void;
  zoomIn(options?: CameraOptions): void;
  zoomOut(options?: CameraOptions): void;
  /** Moves the view over the map, in pixels of the page: a positive `dx` shows more on the right. */
  panBy(dx: number, dy: number, options?: CameraOptions): void;
  readonly camera: Camera;
  /** The part of the map in view. */
  readonly visibleRect: Rect;
  /** From a position on the map to one in the browser window, for example to open a menu there. */
  toClient(point: Point): Point;
  /** The opposite. The result can be beyond the borders of the map. */
  fromClient(point: Point): Point;

  /**
   * Shows shapes in place of those that the same owner gave before, until it gives an empty list. They
   * are over the grid, or over the tokens too with `above`. Later shapes cover the earlier ones, and
   * labels cover all. Keep the same objects for those that did not change: only the others cost.
   */
  draw(owner: string, shapes: readonly MapShape[], layer?: ShapeLayer): void;
  /** Shows the fog of the GM under the shapes and the tokens, in place of the last one. */
  markFog(marks: FogMarks | null): void;
  /** A CSS cursor for the active tool, or null for that of the map. */
  setCursor(cursor: string | null): void;
  /** Tries at once the images that failed, for example when the connection returns. */
  retryImages(): void;

  /**
   * While it is held, as the space bar usually is, the main button drags the map, not the tokens. Each
   * holder holds it on its own.
   */
  holdPan(isHeld: boolean, holder?: string): void;
  /** Takes the dragged tokens back, or cancels the drag of a tool. Returns false if there is none. */
  cancelDrag(): boolean;
  /** Frees the memory and removes the canvas. Later calls do nothing. */
  dispose(): void;
}

/** Loads the graphics library too, which the other pages do not need. */
export async function createMapView(
  container: HTMLElement,
  options: MapViewOptions,
): Promise<MapView> {
  const { PixiMapView } = await import("./pixi-map-view.ts");
  return PixiMapView.create(container, options);
}
