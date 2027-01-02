import type { Point } from "@lucerna/engine";
import type { Size } from "../../rendering/camera.ts";
import { snapToken, type SquareGrid } from "../../rendering/squares.ts";

interface Placed {
  readonly position: Point;
  /** In squares. */
  readonly size: number;
}

/** In squares. Hides the rounding errors. */
const TOLERANCE = 1e-3;
/** Beyond this distance from the target, in squares, a free place is not looked for. */
const MAX_DISTANCE = 200;

/**
 * Free places on the grid for some tokens, one for each size, next to each other and as near as
 * possible to the target. Without any left, a token goes over the others.
 */
export function findPlaces(
  sizes: readonly number[],
  target: Point,
  taken: readonly Placed[],
  map: Size,
  grid: SquareGrid,
): Point[] {
  const all = [...taken];
  return sizes.map((size) => {
    const position = findPlace(size, target, all, map, grid);
    all.push({ position, size });
    return position;
  });
}

function findPlace(
  size: number,
  target: Point,
  taken: readonly Placed[],
  map: Size,
  grid: SquareGrid,
): Point {
  const isNear = (a: number, b: number, squares: number) =>
    Math.abs(a - b) < (squares - TOLERANCE) * grid.size;
  const isFree = ([x, y]: Point) =>
    !taken.some((other) => {
      const reach = (size + other.size) / 2;
      return isNear(x, other.position[0], reach) && isNear(y, other.position[1], reach);
    });

  const [firstX, firstY] = snapToken(target, size, map, grid);
  const last = Math.min(MAX_DISTANCE, Math.ceil(Math.max(map.width, map.height) / grid.size));
  for (let ring = 0; ring <= last; ring++) {
    let best: Point | null = null;
    let shortest = Infinity;
    for (const [column, row] of ringOf(ring)) {
      const distance = column ** 2 + row ** 2;
      if (distance >= shortest) continue;
      const place: Point = [firstX + column * grid.size, firstY + row * grid.size];
      const [x, y] = snapToken(place, size, map, grid);
      // Beyond the border the grid gives another place, which has its own turn.
      if (!isNear(x, place[0], 0.1) || !isNear(y, place[1], 0.1) || !isFree(place)) continue;
      best = place;
      shortest = distance;
    }
    if (best) return best;
  }
  return [firstX, firstY];
}

/** The border of a square of squares around the middle. */
function* ringOf(ring: number): Generator<Point> {
  for (let row = -ring; row <= ring; row++) {
    const step = Math.abs(row) === ring ? 1 : Math.max(1, 2 * ring);
    for (let column = -ring; column <= ring; column += step) yield [column, row];
  }
}
