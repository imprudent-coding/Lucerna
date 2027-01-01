import type { Point } from "@lucerna/engine";
import type { Camera, Rect, Size } from "./camera.ts";
import type { Square, SquareGrid } from "./squares.ts";

/** An address, or a file that is already in the browser. */
export type ImageSource = string | Blob;

/** All positions and lengths are in pixels of the map image, whatever the grid. */
export interface MapModel {
  /** Another `source` is another map: it is shown whole, and nothing moves there from the old one. */
  readonly image: Size & { readonly source: ImageSource };
  readonly grid: SquareGrid & { readonly isShown: boolean };
  readonly tokens: readonly MapToken[];
  /** A rectangle outlined over the map, such as what the players' screen shows. */
  readonly frame?: Rect | null;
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
  /** `false` for the players' screen: pointers do nothing, and send no events. */
  readonly isInteractive: boolean;
  readonly onClick?: (event: MapPointerEvent) => void;
  readonly onDoubleClick?: (event: MapPointerEvent) => void;
  readonly onContextMenu?: (event: MapPointerEvent) => void;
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
  /** The map image is on the screen. */
  readonly onImageShown?: () => void;
  readonly onImageError?: (error: unknown) => void;
}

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

  /** While it is held, as the space bar usually is, the main button drags the map, not the tokens. */
  holdPan(isHeld: boolean): void;
  /** Takes the dragged tokens back. Returns false if there are none. */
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
