import { distance, EPSILON, pointSegmentDistance, segment } from "@lucerna/engine";
import {
  isInsideImage,
  WALL_TOLERANCE,
  type ImageSize,
  type Light,
  type Opening,
  type Point,
  type Scene,
  type Wall,
  type Zone,
} from "@lucerna/schema";

/** What the editor changes: a `Scene` is one, and the editing functions give back a whole one. */
export type Geometry = Pick<Scene, "image" | "walls" | "openings" | "lights" | "zones">;
export type Element = Wall | Opening | Light | Zone;
export type NewId = () => string;

/**
 * Openings narrower than this, in pixels, are taken away instead of made. At twice the tolerance, one that
 * counts as on a wall has at least half of it there.
 */
export const MIN_OPENING_WIDTH = 2 * WALL_TOLERANCE;

/** A straight piece of a wall. */
export interface Stretch {
  a: Point;
  b: Point;
}

export const isSame = (a: Point, b: Point): boolean => distance(a, b) <= EPSILON;

export function clampToImage([x, y]: Point, image: ImageSize): Point {
  if (isInsideImage([x, y], image)) return [x, y];
  return [Math.min(image.width, Math.max(0, x)), Math.min(image.height, Math.max(0, y))];
}

/** One for each pair of points that follow each other, also if they are the same. */
export const stretchesOf = (points: readonly Point[]): Stretch[] =>
  points.slice(1).map((b, index) => ({ a: points[index] ?? b, b }));

/** Where a point is beside a line: how far from `a` along it, and how far from the line. */
export function project({ a, b }: Stretch, point: Point): { along: number; across: number } {
  const length = distance(a, b);
  const x = (b[0] - a[0]) / length;
  const y = (b[1] - a[1]) / length;
  const dx = point[0] - a[0];
  const dy = point[1] - a[1];
  return { along: dx * x + dy * y, across: dy * x - dx * y };
}

/** The point at that distance from `a`. The two ends are copied, so that walls stay joined there. */
export function pointAt({ a, b }: Stretch, along: number): Point {
  const length = distance(a, b);
  if (along <= EPSILON) return [...a];
  if (along >= length - EPSILON) return [...b];
  const t = along / length;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
}

export function distanceTo({ a, b }: Stretch, point: Point): number {
  return pointSegmentDistance(point[0], point[1], segment(a, b));
}

export function closestPoint(stretch: Stretch, point: Point): Point {
  if (isSame(stretch.a, stretch.b)) return [...stretch.a];
  return pointAt(stretch, project(stretch, point).along);
}

/** Without repeated points. Nothing if no wall is left. */
export function cleanPoints(points: readonly Point[]): Point[] | undefined {
  const clean: Point[] = [];
  for (const point of points) {
    const last = clean.at(-1);
    if (!last || !isSame(last, point)) clean.push(point);
  }
  return clean.length > 1 ? clean : undefined;
}

export function replaceById<Item extends { id: string }>(items: Item[], item: Item): Item[] {
  return items.map((other) => (other.id === item.id ? item : other));
}
