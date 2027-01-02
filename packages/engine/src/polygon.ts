import { distance, EPSILON, segment, segmentIntersection, type Point } from "./geometry.ts";

/**
 * Whether two sides of the polygon cross or touch, other than at the corner between them. The polygon
 * is closed implicitly, and a point can be repeated.
 */
export function crossesItself(polygon: readonly Point[]): boolean {
  const corners: Point[] = [];
  for (const point of polygon) {
    const last = corners.at(-1);
    if (last === undefined || distance(last, point) > EPSILON) corners.push(point);
  }
  while (corners.length > 1 && isSame(corners[0], corners.at(-1))) corners.pop();

  const sides = corners.map((corner, i) => segment(corner, corners[(i + 1) % corners.length] ?? corner)); // prettier-ignore
  for (const [i, a] of sides.entries()) {
    const left = Math.min(a.ax, a.bx) - EPSILON;
    const right = Math.max(a.ax, a.bx) + EPSILON;
    const top = Math.min(a.ay, a.by) - EPSILON;
    const bottom = Math.max(a.ay, a.by) + EPSILON;
    for (let j = i + 1; j < sides.length; j++) {
      const b = sides[j];
      if (b === undefined) break;
      if (b.ax < left && b.bx < left) continue;
      if (b.ax > right && b.bx > right) continue;
      if (b.ay < top && b.by < top) continue;
      if (b.ay > bottom && b.by > bottom) continue;
      const shared = segmentIntersection(a, b);
      if (shared === null) continue;
      const isNext = j === i + 1 || (i === 0 && j === sides.length - 1);
      if (!isNext || shared.kind === "overlap") return true;
    }
  }
  return false;
}

function isSame(a: Point | undefined, b: Point | undefined): boolean {
  return a !== undefined && b !== undefined && distance(a, b) <= EPSILON;
}
