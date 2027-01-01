import { distance, type Point } from "@lucerna/engine";
import type { Rect } from "./camera.ts";

/** Widths are in pixels of the page, the same at every zoom, or in pixels of the map. */
type Unit = "screen" | "map";

export interface Stroke {
  /** A valid CSS color: any other makes `draw` throw. */
  readonly color: string;
  readonly width: number;
  /** `screen` if absent. Also of the dashes. */
  readonly unit?: Unit;
  /** Lengths of a dash and of the space after it. */
  readonly dash?: readonly [length: number, space: number];
  /** From 0 to 1. */
  readonly alpha?: number;
}

export interface Fill {
  readonly color: string;
  readonly alpha?: number;
}

interface Outlined {
  readonly stroke?: Stroke;
  readonly fill?: Fill;
}

/** What a tool draws on the map, in pixels of the map image. */
export type MapShape = { readonly id: string } & (
  | { readonly kind: "line"; readonly points: readonly Point[]; readonly stroke: Stroke }
  /** Closed by itself. One that crosses itself is not filled correctly. */
  | ({ readonly kind: "polygon"; readonly points: readonly Point[] } & Outlined)
  | ({ readonly kind: "rect"; readonly rect: Rect } & Outlined)
  | ({ readonly kind: "circle"; readonly center: Point; readonly radius: number } & Outlined)
  /** A mark as large at every zoom: its radius is in pixels of the page. */
  | ({ readonly kind: "point"; readonly position: Point; readonly radius: number } & Outlined)
  /** One line of text, as large at every zoom, with a dark border. */
  | {
      readonly kind: "label";
      /** Its middle. */
      readonly position: Point;
      /** Moves it from there, in pixels of the page. */
      readonly offset?: Point;
      readonly text: string;
      readonly color: string;
      /** In pixels of the page. 14 if absent. */
      readonly size?: number;
    }
);

export function cornersOf({ x, y, width, height }: Rect): Point[] {
  return [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height],
  ];
}

export interface ShapeHit<Shape extends MapShape = MapShape> {
  readonly shape: Shape;
  /** In pixels of the page, from what is drawn. 0 over it. */
  readonly distance: number;
  /** The nearest point of the line, without its width: where a wall would be split. */
  readonly position: Point;
}

/**
 * The shape nearest to a point of the map, within `reach` pixels of the page. Of more than one at the
 * same distance, the one drawn on top. Labels do not count. To prefer some shapes, such as the corners
 * of a wall to the wall, search those alone first.
 */
export function findShape<Shape extends MapShape>(
  shapes: readonly Shape[],
  point: Point,
  { scale, reach }: { readonly scale: number; readonly reach: number },
): ShapeHit<Shape> | null {
  let best: ShapeHit<Shape> | null = null;
  for (const shape of shapes) {
    const near = nearest(shape, point, scale);
    if (!near || near.distance > reach || (best && near.distance > best.distance)) continue;
    best = { shape, ...near };
  }
  return best;
}

type Near = Omit<ShapeHit, "shape">;

function nearest(shape: MapShape, point: Point, scale: number): Near | null {
  if (shape.kind === "label") return null;
  const { stroke } = shape;
  const half = stroke ? (stroke.width / 2) * (stroke.unit === "map" ? scale : 1) : 0;
  const near = (position: Point): Near => ({
    position,
    distance: Math.max(0, distance(position, point) * scale - half),
  });
  const inside: Near = { position: point, distance: 0 };
  if (shape.kind === "circle" || shape.kind === "point") {
    const [center, radius] =
      shape.kind === "circle"
        ? [shape.center, shape.radius]
        : [shape.position, shape.radius / scale];
    const away = distance(center, point);
    if (shape.fill && away <= radius) return inside;
    const ratio = radius / away;
    return near(
      away === 0
        ? [center[0] + radius, center[1]]
        : [center[0] + (point[0] - center[0]) * ratio, center[1] + (point[1] - center[1]) * ratio],
    );
  }
  const points = shape.kind === "rect" ? cornersOf(shape.rect) : shape.points;
  const isClosed = shape.kind !== "line";
  if (shape.kind !== "line" && shape.fill && contains(points, point)) return inside;
  let best: Near | null = null;
  for (const [index, end] of points.entries()) {
    const start = points[index - 1] ?? (isClosed ? points.at(-1) : points.length === 1 && end);
    if (!start) continue;
    const found = near(nearestOnSegment(start, end, point));
    if (!best || found.distance < best.distance) best = found;
  }
  return best;
}

function nearestOnSegment([ax, ay]: Point, [bx, by]: Point, [x, y]: Point): Point {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  if (length === 0) return [ax, ay];
  const part = Math.min(Math.max(((x - ax) * dx + (y - ay) * dy) / length, 0), 1);
  return [ax + dx * part, ay + dy * part];
}

function contains(points: readonly Point[], [x, y]: Point): boolean {
  let isInside = false;
  let [lastX, lastY] = points.at(-1) ?? [0, 0];
  for (const [nextX, nextY] of points) {
    if (nextY > y !== lastY > y && x < ((lastX - nextX) * (y - nextY)) / (lastY - nextY) + nextX) {
      isInside = !isInside;
    }
    [lastX, lastY] = [nextX, nextY];
  }
  return isInside;
}
