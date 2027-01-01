import type { Point } from "@lucerna/engine";

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rect extends Size {
  readonly x: number;
  readonly y: number;
}

export interface Camera {
  /** The point of the map in the middle of the view. */
  readonly center: Point;
  /** Pixels of the page for each pixel of the map. */
  readonly scale: number;
}

/** How far the map can be magnified. A map smaller than the view goes up to twice its fit. */
const MAX_SCALE = 8;
/** The smallest scale, as a part of the one that fits the whole map. */
const MIN_FIT = 0.5;

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const fitScale = (size: Size, view: Size) =>
  Math.min(view.width / size.width, view.height / size.height);

/** Keeps a point of the map in the middle of the view, and the scale reasonable. */
export function limitCamera({ center, scale }: Camera, view: Size, map: Size): Camera {
  const fit = fitScale(map, view);
  return {
    center: [clamp(center[0], 0, map.width), clamp(center[1], 0, map.height)],
    scale: clamp(scale, fit * MIN_FIT, Math.max(MAX_SCALE, fit * 2)),
  };
}

/** Shows the whole rectangle, as large as possible. */
export function fitRect(rect: Rect, view: Size, map: Size): Camera {
  const center: Point = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  return limitCamera({ center, scale: fitScale(rect, view) }, view, map);
}

export function toMap({ center, scale }: Camera, view: Size, [x, y]: Point): Point {
  return [center[0] + (x - view.width / 2) / scale, center[1] + (y - view.height / 2) / scale];
}

export function toScreen({ center, scale }: Camera, view: Size, [x, y]: Point): Point {
  return [(x - center[0]) * scale + view.width / 2, (y - center[1]) * scale + view.height / 2];
}

/** The point of the map under `anchor`, which is in pixels of the view, stays there. */
export function zoomAt(
  camera: Camera,
  view: Size,
  map: Size,
  anchor: Point,
  factor: number,
): Camera {
  const { scale } = limitCamera({ ...camera, scale: camera.scale * factor }, view, map);
  const [x, y] = toMap(camera, view, anchor);
  const ratio = camera.scale / scale;
  const center: Point = [x + (camera.center[0] - x) * ratio, y + (camera.center[1] - y) * ratio];
  return limitCamera({ center, scale }, view, map);
}

/** Moves the view over the map, in pixels of the page. */
export function panBy(camera: Camera, view: Size, map: Size, dx: number, dy: number): Camera {
  const { center, scale } = camera;
  return limitCamera(
    { center: [center[0] + dx / scale, center[1] + dy / scale], scale },
    view,
    map,
  );
}

/** What is in view, without the space around the map. */
export function visibleRect(camera: Camera, view: Size, map: Size): Rect {
  const [left, top] = toMap(camera, view, [0, 0]);
  const [right, bottom] = toMap(camera, view, [view.width, view.height]);
  const x = clamp(left, 0, map.width);
  const y = clamp(top, 0, map.height);
  return {
    x,
    y,
    width: clamp(right, 0, map.width) - x,
    height: clamp(bottom, 0, map.height) - y,
  };
}

/**
 * The camera on the way between two others. The size of the area in view changes evenly, so the
 * point under the anchor of a zoom does not move on the way.
 */
export function between(from: Camera, to: Camera, progress: number): Camera {
  const mix = (a: number, b: number) => a + (b - a) * progress;
  return {
    center: [mix(from.center[0], to.center[0]), mix(from.center[1], to.center[1])],
    scale: 1 / mix(1 / from.scale, 1 / to.scale),
  };
}
