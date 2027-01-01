import type { Point } from "./geometry.ts";

export type Segment = readonly [from: Point, to: Point];

/** Two things closer than this touch, in pixels: the difference comes from rounding. */
export const TOUCHING = 1e-6;

export function distance(a: Point, b: Point): number {
  // Math.hypot is much slower, and this runs for every pair of things on a map.
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  return Math.sqrt(x * x + y * y);
}

export function distanceToSegment(point: Point, [from, to]: Segment): number {
  const x = to[0] - from[0];
  const y = to[1] - from[1];
  const along = ((point[0] - from[0]) * x + (point[1] - from[1]) * y) / (x * x + y * y);
  const t = Math.min(1, Math.max(0, along));
  return distance(point, [from[0] + t * x, from[1] + t * y]);
}

/** Positive on one side of the line, negative on the other. */
function sideOf(point: Point, [from, to]: Segment): number {
  return (to[0] - from[0]) * (point[1] - from[1]) - (to[1] - from[1]) * (point[0] - from[0]);
}

export function touch(s: Segment, t: Segment): boolean {
  return (
    (sideOf(s[0], t) * sideOf(s[1], t) < 0 && sideOf(t[0], s) * sideOf(t[1], s) < 0) ||
    s.some((point) => distanceToSegment(point, t) <= TOUCHING) ||
    t.some((point) => distanceToSegment(point, s) <= TOUCHING)
  );
}

/** A segment that runs beside a line. Positions are distances from the start of the line. */
export interface Alongside {
  segment: Segment;
  /** The ends of the segment, in the direction of the line. They can be beyond its ends. */
  first: Point;
  last: Point;
  start: number;
  end: number;
}

/** Null unless the segment is within the tolerance of the line wherever they are side by side. */
export function runAlong(line: Segment, segment: Segment, tolerance: number): Alongside | null {
  const length = distance(...line);
  const x = (line[1][0] - line[0][0]) / length;
  const y = (line[1][1] - line[0][1]) / length;
  const project = (point: Point) => {
    const dx = point[0] - line[0][0];
    const dy = point[1] - line[0][1];
    return { point, along: dx * x + dy * y, across: dx * y - dy * x };
  };
  let first = project(segment[0]);
  let last = project(segment[1]);
  if (first.along > last.along) [first, last] = [last, first];

  const run = last.along - first.along;
  const rise = last.across - first.across;
  const low = Math.max(0, first.along);
  const high = Math.min(length, last.along);
  if (high - low <= TOUCHING || run <= Math.abs(rise)) return null;
  const isClose = (along: number) =>
    Math.abs(first.across + ((along - first.along) / run) * rise) <= tolerance;
  if (!isClose(low) || !isClose(high)) return null;
  return { segment, first: first.point, last: last.point, start: first.along, end: last.along };
}
