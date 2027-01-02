import { EPSILON, pointSegmentDistance, type Point, type Segment } from "./geometry.ts";

// How the region reached from one origin is computed, and why nothing leaks through corners, is in
// docs/decisions/0005-light-and-vision.md.

/** What stops sight and light. */
export interface Obstacles {
  readonly segments: readonly Segment[];
  /** The ends of the segments, each position once. */
  readonly vertices: readonly Point[];
  /** The openings that stop neither, as placed on their walls. */
  readonly openings: readonly { readonly id: string; readonly segment: Segment }[];
  /** The part used of the work allowed for the openings: 1 if some of them were left as walls. */
  readonly work: number;
  /** Size of the map, in pixels. Nothing is reached outside it. */
  readonly width: number;
  readonly height: number;
}

/**
 * The region reached from an origin in straight lines: for every direction, the first line met.
 *
 * Directions are numbers from 0 to 4, one unit for each quadrant. `starts[i]` is where the line
 * `lines[i]` begins to be the first one; it lasts until the next start.
 */
export interface Reach {
  readonly origin: Point;
  readonly width: number;
  readonly height: number;
  /** Empty if the origin is on an obstacle. */
  readonly starts: readonly number[];
  readonly lines: readonly number[];
  /** Line `i` holds the points p, relative to the origin, where x[i] * p.x + y[i] * p.y = 1. */
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/** The first lines are the edges of the map. */
const EDGES = 4;
const NOTHING = -1;
/** Vertices of an area closer than this, in pixels, become one. */
const MERGE_DISTANCE = 10 * EPSILON;
/** Largest distance between a circle and the polygon that stands for it, in pixels. */
const ARC_ERROR = 0.1;

interface Envelope {
  starts: number[];
  lines: number[];
}

/** Whether the rectangle around a segment comes within the radius: quick, for the many that do not. */
function isAround(s: Segment, x: number, y: number, radius: number): boolean {
  return (
    (s.ax - x <= radius || s.bx - x <= radius) &&
    (x - s.ax <= radius || x - s.bx <= radius) &&
    (s.ay - y <= radius || s.by - y <= radius) &&
    (y - s.ay <= radius || y - s.by <= radius)
  );
}

/** How many obstacles `reachFrom` has to merge, never less. */
export function countAround(segments: readonly Segment[], [x, y]: Point, radius: number): number {
  let count = 0;
  for (const s of segments) if (isAround(s, x, y, radius)) count++;
  return count;
}

/** Obstacles farther than `radius` are ignored, so the result is valid only within it. */
export function reachFrom(obstacles: Obstacles, origin: Point, radius = Infinity): Reach {
  const { width, height } = obstacles;
  const [ox, oy] = origin;
  const x: number[] = [];
  const y: number[] = [];
  const pieces: Envelope[] = [];
  const reach = { origin, width, height, x, y };

  /** Adds the line through two points relative to the origin, between their two directions. */
  const addLine = (ax: number, ay: number, bx: number, by: number) => {
    // Measured from one end: a difference of products of both ends would lose the digits of a line
    // as short as the tolerance.
    const ex = bx - ax;
    const ey = by - ay;
    const cross = ax * ey - ay * ex;
    pieces.push(
      cross > 0
        ? between(directionOf(ax, ay), directionOf(bx, by), x.length)
        : between(directionOf(bx, by), directionOf(ax, ay), x.length),
    );
    x.push(ey / cross);
    y.push(-ex / cross);
  };

  // The edges of the map, moved slightly outwards: the origin is strictly inside them, and a wall
  // along an edge comes before it.
  const left = Math.min(0, ox) - 2 * EPSILON - ox;
  const top = Math.min(0, oy) - 2 * EPSILON - oy;
  const right = Math.max(width, ox) + 2 * EPSILON - ox;
  const bottom = Math.max(height, oy) + 2 * EPSILON - oy;
  addLine(left, top, right, top);
  addLine(right, top, right, bottom);
  addLine(right, bottom, left, bottom);
  addLine(left, bottom, left, top);

  for (const s of obstacles.segments) {
    if (!isAround(s, ox, oy, radius)) continue;
    const d = pointSegmentDistance(ox, oy, s);
    if (d <= EPSILON) return { ...reach, starts: [], lines: [] };
    if (d > radius) continue;
    const ax = s.ax - ox;
    const ay = s.ay - oy;
    const bx = s.bx - ox;
    const by = s.by - oy;
    // A wall seen end-on has no width: its closest end, added below, hides all of it.
    const farthest = Math.sqrt(Math.max(ax * ax + ay * ay, bx * bx + by * by));
    if (Math.abs(ax * by - ay * bx) > EPSILON * farthest) addLine(ax, ay, bx, by);
  }
  // Every end is also an obstacle as wide as the tolerance, facing the origin.
  for (const vertex of obstacles.vertices) {
    const ax = vertex[0] - ox;
    const ay = vertex[1] - oy;
    if (Math.abs(ax) > radius || Math.abs(ay) > radius) continue;
    const d = Math.sqrt(ax * ax + ay * ay);
    if (d > radius) continue;
    const ex = (-ay / d) * EPSILON;
    const ey = (ax / d) * EPSILON;
    addLine(ax - ex, ay - ey, ax + ex, ay + ey);
  }
  return { ...reach, ...closest(pieces, x, y) };
}

/** Whether nothing stands between the origin and the point. A point on an obstacle is blocked. */
export function reaches(reach: Reach, [px, py]: Point): boolean {
  const { origin, width, height, starts, lines } = reach;
  if (starts.length === 0 || px < 0 || py < 0 || px > width || py > height) return false;
  const dx = px - origin[0];
  const dy = py - origin[1];
  if (dx * dx + dy * dy <= EPSILON * EPSILON) return true;

  const direction = directionOf(dx, dy);
  let low = 0;
  let high = starts.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if ((starts[middle] ?? 0) <= direction) low = middle;
    else high = middle;
  }
  const line = lines[low] ?? NOTHING;
  if (line < EDGES) return true;
  const x = reach.x[line] ?? 0;
  const y = reach.y[line] ?? 0;
  return 1 - (x * dx + y * dy) > EPSILON * Math.sqrt(x * x + y * y);
}

/** The region as a polygon, cut to a circle around the origin. Empty if it has no area. */
export function reachArea(reach: Reach, radius = Infinity): Point[] {
  const { origin, starts, lines } = reach;
  const area: Point[] = [];
  if (radius <= 0) return area;
  const add = (x: number, y: number) => {
    const point: Point = [origin[0] + x, origin[1] + y];
    const last = area.at(-1);
    if (last === undefined || !isSamePlace(last, point)) area.push(point);
  };

  for (const [i, line] of lines.entries()) {
    const x = reach.x[line] ?? 0;
    const y = reach.y[line] ?? 0;
    const at = (direction: number): Point => {
      const dx = directionX(direction);
      const dy = directionY(direction);
      const inverse = x * dx + y * dy;
      return [dx / inverse, dy / inverse];
    };
    const from = at(starts[i] ?? 0);
    const to = at(starts[i + 1] ?? 4);
    const inside = radius === Infinity ? ([0, 1] as const) : insideCircle(from, to, radius);
    const along = (t: number): Point => [
      from[0] + t * (to[0] - from[0]),
      from[1] + t * (to[1] - from[1]),
    ];
    if (inside === null) {
      addArc(from, to, radius, add);
      continue;
    }
    const [enter, leave] = inside;
    if (enter > 0) addArc(from, along(enter), radius, add);
    add(...along(enter));
    add(...along(leave));
    if (leave < 1) addArc(along(leave), to, radius, add);
  }

  const [first] = area;
  while (first !== undefined && area.length > 1 && isSamePlace(first, area.at(-1) ?? first)) {
    area.pop();
  }
  return area.length < 3 ? [] : area;
}

/** A line that covers the directions from `from` to `to`, possibly across 0. */
function between(from: number, to: number, line: number): Envelope {
  const starts = from < to ? [0, from, to] : [0, to, from];
  const lines = from < to ? [NOTHING, line, NOTHING] : [line, NOTHING, line];
  return { starts, lines };
}

/** Merges envelopes in pairs, neighbours first, until one is left. */
function closest(pieces: Envelope[], x: readonly number[], y: readonly number[]): Envelope {
  let current = pieces;
  while (current.length > 1) {
    const merged: Envelope[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const a = current[i];
      const b = current[i + 1];
      if (a !== undefined) merged.push(b === undefined ? a : merge(a, b, x, y));
    }
    current = merged;
  }
  return current[0] ?? { starts: [], lines: [] };
}

/** For every direction, the closer of two envelopes. */
function merge(a: Envelope, b: Envelope, x: readonly number[], y: readonly number[]): Envelope {
  const starts: number[] = [];
  const lines: number[] = [];
  let last: number | undefined;
  const push = (start: number, line: number) => {
    if (line === last) return;
    starts.push(start);
    lines.push(line);
    last = line;
  };

  let i = 0;
  let j = 0;
  let from = 0;
  while (from < 4) {
    const endA = a.starts[i + 1] ?? 4;
    const endB = b.starts[j + 1] ?? 4;
    const lineA = a.lines[i] ?? NOTHING;
    const lineB = b.lines[j] ?? NOTHING;
    let to = Math.min(endA, endB);
    if (to > from) {
      if (lineA === NOTHING || lineB === NOTHING) {
        push(from, lineA === NOTHING ? lineB : lineA);
      } else {
        // Inside a quadrant the inverse of the distance is linear, so two lines cross once at most.
        to = Math.min(to, Math.floor(from) + 1);
        const dx = (x[lineA] ?? 0) - (x[lineB] ?? 0);
        const dy = (y[lineA] ?? 0) - (y[lineB] ?? 0);
        const atFrom = dx * directionX(from) + dy * directionY(from);
        const atTo = dx * directionX(to) + dy * directionY(to);
        if (atFrom >= 0 && atTo >= 0) {
          push(from, lineA);
        } else if (atFrom <= 0 && atTo <= 0) {
          push(from, lineB);
        } else {
          push(from, atFrom > 0 ? lineA : lineB);
          push(from + (to - from) * (atFrom / (atFrom - atTo)), atFrom > 0 ? lineB : lineA);
        }
      }
    }
    from = to;
    if (endA <= to) i++;
    if (endB <= to) j++;
  }
  return { starts, lines };
}

/**
 * A number from 0 (included) to 4 (excluded) that grows with the angle. Unlike an angle it needs
 * only arithmetic, and the direction it stands for is linear inside each quadrant.
 */
function directionOf(x: number, y: number): number {
  if (x > 0 && y >= 0) return y / (x + y);
  if (y > 0) return 1 - x / (y - x);
  if (x < 0) return 2 + y / (x + y);
  const direction = 3 + x / (x - y);
  return direction < 4 ? direction : 0;
}

function directionX(direction: number): number {
  const quadrant = Math.floor(direction);
  const f = direction - quadrant;
  if (quadrant === 1) return -f;
  if (quadrant === 2) return f - 1;
  return quadrant === 3 ? f : 1 - f;
}

function directionY(direction: number): number {
  const quadrant = Math.floor(direction);
  const f = direction - quadrant;
  if (quadrant === 1) return 1 - f;
  if (quadrant === 2) return -f;
  return quadrant === 3 ? f - 1 : f;
}

/** The part of a segment inside a circle around 0, as fractions of its length. */
function insideCircle(from: Point, to: Point, radius: number): [number, number] | null {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const a = dx * dx + dy * dy;
  const b = from[0] * dx + from[1] * dy;
  const c = from[0] * from[0] + from[1] * from[1] - radius * radius;
  if (a === 0) return c <= 0 ? [0, 1] : null;
  const discriminant = b * b - a * c;
  if (discriminant <= 0) return null;
  const root = Math.sqrt(discriminant);
  const enter = Math.max(0, (-b - root) / a);
  const leave = Math.min(1, (-b + root) / a);
  return enter < leave ? [enter, leave] : null;
}

/** The arc around 0 from one direction to the next, as points on the circle. */
function addArc(from: Point, to: Point, radius: number, add: (x: number, y: number) => void) {
  const start = Math.atan2(from[1], from[0]);
  const turn = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  const widest = 2 * Math.acos(Math.max(0, 1 - ARC_ERROR / radius));
  const steps = Math.max(1, Math.ceil(turn / widest));
  for (let i = 0; i <= steps; i++) {
    const angle = start + (turn * i) / steps;
    add(radius * Math.cos(angle), radius * Math.sin(angle));
  }
}

function isSamePlace(a: Point, b: Point): boolean {
  return Math.abs(a[0] - b[0]) <= MERGE_DISTANCE && Math.abs(a[1] - b[1]) <= MERGE_DISTANCE;
}
