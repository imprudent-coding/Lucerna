/** A position in image pixels, with y growing downwards. Same form as in the scene file. */
export type Point = readonly [x: number, y: number];

/** A straight piece of wall from (ax, ay) to (bx, by). Flat, because hot loops scan many of them. */
export interface Segment {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

/**
 * The only tolerance for deciding whether things touch, in pixels. It is always compared with a
 * distance, never with a raw cross product or a ratio. Doubts are resolved as "touching", so a
 * ray that grazes a wall is blocked. See docs/decisions/0003-geometry-and-map-generator.md.
 */
export const EPSILON = 1e-6;

export function segment(a: Point, b: Point): Segment {
  return { ax: a[0], ay: a[1], bx: b[0], by: b[1] };
}

export function distance(a: Point, b: Point): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * The side of the line from `a` to `b` on which `c` lies: 1 if the turn a, b, c is clockwise on
 * screen, -1 if counterclockwise, 0 if `c` is within `EPSILON` of the line or `a` equals `b`.
 */
export function orientation(a: Point, b: Point, c: Point): -1 | 0 | 1 {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  if (Math.abs(cross) <= EPSILON * distance(a, b)) return 0;
  return cross > 0 ? 1 : -1;
}

export function pointSegmentDistance(px: number, py: number, s: Segment): number {
  const dx = s.bx - s.ax;
  const dy = s.by - s.ay;
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared === 0 ? 0 : ((px - s.ax) * dx + (py - s.ay) * dy) / lengthSquared;
  const t = Math.min(1, Math.max(0, along));
  const ex = s.ax + t * dx - px;
  const ey = s.ay + t * dy - py;
  return Math.sqrt(ex * ex + ey * ey);
}

export type Intersection =
  | { readonly kind: "point"; readonly point: Point }
  | { readonly kind: "overlap"; readonly from: Point; readonly to: Point };

/** What two closed segments share, or null. Segments within `EPSILON` of each other touch. */
export function segmentIntersection(s: Segment, t: Segment): Intersection | null {
  const touching: Point[] = [];
  if (pointSegmentDistance(s.ax, s.ay, t) <= EPSILON) touching.push([s.ax, s.ay]);
  if (pointSegmentDistance(s.bx, s.by, t) <= EPSILON) touching.push([s.bx, s.by]);
  if (pointSegmentDistance(t.ax, t.ay, s) <= EPSILON) touching.push([t.ax, t.ay]);
  if (pointSegmentDistance(t.bx, t.by, s) <= EPSILON) touching.push([t.bx, t.by]);

  const [first] = touching;
  if (first !== undefined) {
    // Segments are convex: if they touch at two distinct places, they overlap in between.
    let from = first;
    let to = first;
    for (const p of touching) {
      for (const q of touching) {
        if (distance(p, q) > distance(from, to)) [from, to] = [p, q];
      }
    }
    return distance(from, to) > EPSILON
      ? { kind: "overlap", from, to }
      : { kind: "point", point: first };
  }

  // No end touches the other segment, so what remains is a crossing well inside both, or nothing.
  const sx = s.bx - s.ax;
  const sy = s.by - s.ay;
  const tx = t.bx - t.ax;
  const ty = t.by - t.ay;
  const a = tx * (s.ay - t.ay) - ty * (s.ax - t.ax);
  const b = tx * (s.by - t.ay) - ty * (s.bx - t.ax);
  const c = sx * (t.ay - s.ay) - sy * (t.ax - s.ax);
  const d = sx * (t.by - s.ay) - sy * (t.bx - s.ax);
  const crosses = ((a < 0 && b > 0) || (a > 0 && b < 0)) && ((c < 0 && d > 0) || (c > 0 && d < 0));
  if (!crosses) return null;
  const along = a / (a - b);
  return { kind: "point", point: [s.ax + along * sx, s.ay + along * sy] };
}

/**
 * Distance from the origin to the closest point where the ray meets the segment, or `Infinity`.
 * The direction must be a unit vector.
 *
 * The ray is blocked when it passes within `EPSILON` of the segment, ends included. An origin on
 * the segment gives 0 in every direction.
 */
export function raySegmentDistance(
  originX: number,
  originY: number,
  directionX: number,
  directionY: number,
  s: Segment,
): number {
  const ax = s.ax - originX;
  const ay = s.ay - originY;
  const bx = s.bx - originX;
  const by = s.by - originY;

  // Signed distances of the two ends from the line of the ray. An end shared by two segments gives
  // exactly the same number for both, so no rounding can let the ray pass between them.
  const sideA = directionX * ay - directionY * ax;
  const sideB = directionX * by - directionY * bx;
  if ((sideA > EPSILON && sideB > EPSILON) || (sideA < -EPSILON && sideB < -EPSILON)) {
    return Infinity;
  }
  // When ray and wall are almost parallel, the crossing computed below can be far from the origin
  // even if the origin is on the wall.
  if (pointSegmentDistance(originX, originY, s) <= EPSILON) return 0;

  const alongA = directionX * ax + directionY * ay;
  const alongB = directionX * bx + directionY * by;
  let hit: number;
  if (Math.abs(sideA) <= EPSILON && Math.abs(sideB) <= EPSILON) {
    if (Math.max(alongA, alongB) < -EPSILON) return Infinity;
    hit = Math.min(alongA, alongB);
  } else {
    const t = Math.min(1, Math.max(0, sideA / (sideA - sideB)));
    hit = alongA + t * (alongB - alongA);
    if (hit < -EPSILON) return Infinity;
  }
  return Math.max(0, hit);
}

/**
 * Whether the point is inside the polygon or within `EPSILON` of its boundary. The polygon is
 * closed implicitly; where it crosses itself, the even-odd rule applies.
 */
export function pointInPolygon(point: Point, polygon: readonly Point[]): boolean {
  const [x, y] = point;
  let inside = false;
  let previous = polygon.at(-1);
  for (const current of polygon) {
    if (previous === undefined) break;
    // Taking an array apart is ten times slower, and there can be thousands of sides.
    const cx = current[0];
    const cy = current[1];
    const px = previous[0];
    const py = previous[1];
    // Most sides are far from the point.
    const isNear =
      (x >= cx - EPSILON || x >= px - EPSILON) &&
      (x <= cx + EPSILON || x <= px + EPSILON) &&
      (y >= cy - EPSILON || y >= py - EPSILON) &&
      (y <= cy + EPSILON || y <= py + EPSILON);
    if (isNear && pointSegmentDistance(x, y, segment(previous, current)) <= EPSILON) return true;
    if (cy > y !== py > y && x < cx + ((y - cy) / (py - cy)) * (px - cx)) inside = !inside;
    previous = current;
  }
  return inside;
}
