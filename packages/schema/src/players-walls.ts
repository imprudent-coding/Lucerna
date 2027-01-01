import { samePoint, type Opening, type Point, type Wall } from "./geometry.ts";
import { isOnWall, listSegments, WALL_TOLERANCE } from "./opening-on-wall.ts";

type Piece = [from: Point, to: Point];

/** Differences below these come from rounding, in radians and in pixels. */
const SAME_ANGLE = 1e-9;
const SAME_PLACE = 1e-6;

/**
 * The walls for the players, with the secret doors turned into wall. Pieces that continue or cover
 * each other become one, and the result is sorted: it depends only on where there is wall, not on
 * how it was drawn or in which order.
 */
export function playersWalls(walls: readonly Wall[], openings: readonly Opening[]): Piece[] {
  const pieces = walls.flatMap(({ points }) =>
    points.slice(1).map((point, index): Piece => [points[index] ?? point, point]),
  );
  const segments = listSegments(walls);
  for (const opening of openings) {
    // On a wall there is nothing to add: the wall is whole under its openings.
    if (opening.type !== "secret_door" || isOnWall(opening, segments)) continue;
    pieces.push(closeGap([opening.from, opening.to], walls));
  }
  return mergePieces(pieces);
}

/** Moves the ends to the wall ends they almost touch, as light would show the crack. */
function closeGap([from, to]: Piece, walls: readonly Wall[]): Piece {
  const closed: Piece = [closestVertex(from, walls), closestVertex(to, walls)];
  return samePoint(...closed) ? [from, to] : closed;
}

function closestVertex(point: Point, walls: readonly Wall[]): Point {
  let closest = point;
  let closestDistance = WALL_TOLERANCE;
  for (const { points } of walls) {
    for (const vertex of points) {
      const distance = Math.hypot(vertex[0] - point[0], vertex[1] - point[1]);
      if (distance > closestDistance || (distance === closestDistance && closest !== point)) {
        continue;
      }
      closest = vertex;
      closestDistance = distance;
    }
  }
  return closest;
}

/** A piece with the line it lies on and the stretch it takes of it. */
interface Stretch {
  from: Point;
  to: Point;
  angle: number;
  /** Distance of the line from the origin. */
  offset: number;
  start: number;
  end: number;
}

function toStretch([a, b]: Piece): Stretch {
  const [from, to] = comparePoints(a, b) < 0 ? [a, b] : [b, a];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const x = (to[0] - from[0]) / length;
  const y = (to[1] - from[1]) / length;
  return {
    from,
    to,
    angle: Math.atan2(y, x),
    offset: from[0] * y - from[1] * x,
    start: from[0] * x + from[1] * y,
    end: to[0] * x + to[1] * y,
  };
}

function mergePieces(pieces: readonly Piece[]): Piece[] {
  const stretches = pieces.filter(([from, to]) => !samePoint(from, to)).map(toStretch);
  return groupBy(stretches, ({ angle }) => angle, SAME_ANGLE)
    .flatMap((parallel) => groupBy(parallel, ({ offset }) => offset, SAME_PLACE))
    .flatMap(mergeAligned)
    .sort((a, b) => comparePoints(a[0], b[0]) || comparePoints(a[1], b[1]));
}

/** Sorts the items and splits them where the value jumps by more than the tolerance. */
function groupBy<Item>(items: Item[], valueOf: (item: Item) => number, tolerance: number) {
  const groups: Item[][] = [];
  let previous = -Infinity;
  for (const item of items.toSorted((a, b) => valueOf(a) - valueOf(b))) {
    const value = valueOf(item);
    if (value - previous > tolerance) groups.push([]);
    groups.at(-1)?.push(item);
    previous = value;
  }
  return groups;
}

function mergeAligned(stretches: Stretch[]): Piece[] {
  const merged: Stretch[] = [];
  for (const stretch of stretches.toSorted((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (!last || stretch.start > last.end + SAME_PLACE) {
      merged.push({ ...stretch });
    } else if (stretch.end > last.end) {
      last.to = stretch.to;
      last.end = stretch.end;
    }
  }
  return merged.map(({ from, to }) => [from, to]);
}

function comparePoints(a: Point, b: Point): number {
  return a[0] - b[0] || a[1] - b[1];
}
