import {
  distance,
  EPSILON,
  pointSegmentDistance,
  segment,
  type Point,
  type Segment,
} from "./geometry.ts";

/** How far from a wall, in pixels, an opening can be drawn and still belong to it. */
export const OPENING_TOLERANCE = 3;

export interface WallLine {
  readonly points: readonly Point[];
}

export interface OpeningLine {
  readonly id: string;
  readonly from: Point;
  readonly to: Point;
}

export interface CutWalls {
  /** What remains of the walls. */
  readonly walls: Segment[];
  /** One for each opening given, in the same order, also for those that lie on no wall. */
  readonly openings: { readonly id: string; readonly segment: Segment }[];
}

interface SnappedOpening {
  readonly drawn: OpeningLine;
  readonly from: Point;
  readonly to: Point;
}

/** The stretch of one wall segment that an opening replaces, as distances from its start. */
interface Cut {
  readonly low: number;
  readonly high: number;
  readonly lowEnd: Point;
  readonly highEnd: Point;
}

/**
 * Replaces the stretches of wall under the openings.
 *
 * The ends of an opening move by at most `OPENING_TOLERANCE`, to the closest wall vertex or else
 * onto the closest wall, and the remaining walls reach exactly those ends. An opening cuts only
 * the segments it lies along: one drawn across a real corner leaves the far side uncut.
 */
export function cutOpenings(
  walls: readonly WallLine[],
  openings: readonly OpeningLine[],
): CutWalls {
  const segments = walls.flatMap(wallSegments);
  const snapped = openings.map((opening) => snapOpening(opening, segments));
  return {
    walls: segments.flatMap((wall) => cutSegment(wall, snapped)),
    openings: snapped.map(({ drawn, from, to }) => ({ id: drawn.id, segment: segment(from, to) })),
  };
}

/** The straight pieces of a wall, without those of zero length. */
export function wallSegments(wall: WallLine): Segment[] {
  const segments: Segment[] = [];
  let previous: Point | undefined;
  for (const point of wall.points) {
    if (previous === undefined) {
      previous = point;
    } else if (distance(previous, point) > EPSILON) {
      segments.push(segment(previous, point));
      previous = point;
    }
  }
  return segments;
}

function snapOpening(drawn: OpeningLine, walls: readonly Segment[]): SnappedOpening {
  const from = snapPoint(drawn.from, walls);
  const to = snapPoint(drawn.to, walls);
  // An opening as short as the tolerance could collapse into a point.
  return distance(from, to) > EPSILON ? { drawn, from, to } : { drawn, ...drawn };
}

function snapPoint(point: Point, walls: readonly Segment[]): Point {
  let vertex: Point | undefined;
  let vertexDistance = OPENING_TOLERANCE;
  let closest: Segment | undefined;
  let closestDistance = OPENING_TOLERANCE;
  for (const wall of walls) {
    const ends: Point[] = [
      [wall.ax, wall.ay],
      [wall.bx, wall.by],
    ];
    for (const end of ends) {
      const d = distance(point, end);
      if (d < vertexDistance || (d === vertexDistance && vertex === undefined)) {
        vertex = end;
        vertexDistance = d;
      }
    }
    const d = pointSegmentDistance(point[0], point[1], wall);
    if (d < closestDistance || (d === closestDistance && closest === undefined)) {
      closest = wall;
      closestDistance = d;
    }
  }
  if (vertex !== undefined) return vertex;
  // Without this check a point already on the wall would move by a rounding error.
  if (closest === undefined || closestDistance <= EPSILON) return point;
  return pointAt(closest, project(closest, point).along);
}

function cutSegment(wall: Segment, openings: readonly SnappedOpening[]): Segment[] {
  const length = distance([wall.ax, wall.ay], [wall.bx, wall.by]);
  const cuts = openings
    .map((opening) => findCut(wall, length, opening))
    .filter((cut) => cut !== null)
    .sort((a, b) => a.low - b.low);
  if (cuts.length === 0) return [wall];

  const pieces: Segment[] = [];
  let reached = 0;
  let reachedPoint: Point = [wall.ax, wall.ay];
  for (const { low, high, lowEnd, highEnd } of cuts) {
    if (low >= reached - EPSILON) {
      const stop = low > reached + EPSILON ? meet(wall, low, lowEnd) : reachedPoint;
      addPiece(pieces, reachedPoint, stop);
      addPiece(pieces, stop, lowEnd);
    }
    if (high > reached) {
      reached = high;
      reachedPoint = high < length - EPSILON ? meet(wall, high, highEnd) : [wall.bx, wall.by];
      if (high <= length + EPSILON) addPiece(pieces, highEnd, reachedPoint);
    }
  }
  if (reached < length - EPSILON) addPiece(pieces, reachedPoint, [wall.bx, wall.by]);
  return pieces;
}

function findCut(wall: Segment, length: number, opening: SnappedOpening): Cut | null {
  const from = project(wall, opening.from).along;
  const to = project(wall, opening.to).along;
  const cut: Cut =
    from <= to
      ? { low: from, high: to, lowEnd: opening.from, highEnd: opening.to }
      : { low: to, high: from, lowEnd: opening.to, highEnd: opening.from };
  const low = Math.max(0, cut.low);
  const high = Math.min(length, cut.high);
  if (high - low <= EPSILON) return null;

  // The opening as it was drawn must run along the wall, close to it over the whole stretch.
  const start = project(wall, opening.drawn.from);
  const end = project(wall, opening.drawn.to);
  const run = end.along - start.along;
  const rise = end.across - start.across;
  if (Math.abs(run) <= Math.abs(rise)) return null;
  const isClose = (along: number) => {
    const t = Math.min(1, Math.max(0, (along - start.along) / run));
    return Math.abs(start.across + t * rise) <= OPENING_TOLERANCE + EPSILON;
  };
  return isClose(low) && isClose(high) ? cut : null;
}

/**
 * Where a wall stops to meet the end of an opening: that exact point if it is on the wall,
 * otherwise the point beside it. A wall is never bent, because others may be attached to it.
 */
function meet(wall: Segment, along: number, end: Point): Point {
  const beside = pointAt(wall, along);
  return distance(beside, end) <= EPSILON ? end : beside;
}

function addPiece(pieces: Segment[], a: Point, b: Point): void {
  if (distance(a, b) > EPSILON) pieces.push(segment(a, b));
}

/** Coordinates of a point relative to the start and the direction of a wall, in pixels. */
function project(wall: Segment, [x, y]: Point): { along: number; across: number } {
  const dx = wall.bx - wall.ax;
  const dy = wall.by - wall.ay;
  const length = Math.sqrt(dx * dx + dy * dy);
  return {
    along: ((x - wall.ax) * dx + (y - wall.ay) * dy) / length,
    across: (dx * (y - wall.ay) - dy * (x - wall.ax)) / length,
  };
}

function pointAt(wall: Segment, along: number): Point {
  const dx = wall.bx - wall.ax;
  const dy = wall.by - wall.ay;
  const t = along / Math.sqrt(dx * dx + dy * dy);
  return [wall.ax + t * dx, wall.ay + t * dy];
}
