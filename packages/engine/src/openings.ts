import {
  distance,
  EPSILON,
  pointSegmentDistance,
  segment,
  segmentIntersection,
  type Point,
  type Segment,
} from "./geometry.ts";

/** How far from a wall, in pixels, an opening can be drawn and still belong to it. */
export const OPENING_TOLERANCE = 2;

/**
 * Wall segments beside one opening, far above any real map. An opening with more cuts nothing and stays wall:
 * the work on each grows with the cube of them.
 */
const MAX_BESIDE = 64;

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
  readonly segment: Segment;
  /** The only walls that it can cut or touch. */
  readonly beside: readonly Segment[];
}

/** The stretch of one wall segment that an opening replaces. */
interface Cut {
  /** Distances from the start of the wall. */
  readonly low: number;
  readonly high: number;
  /** Where the wall stops and where it starts again. */
  readonly lowEnd: Point;
  readonly highEnd: Point;
  readonly opening: SnappedOpening;
}

/**
 * Replaces the stretches of wall under the openings.
 *
 * The ends of an opening move by at most `OPENING_TOLERANCE`, to the closest wall vertex or else
 * onto the closest wall. An opening cuts only the segments it lies along: one drawn across a real
 * corner leaves the far side uncut.
 *
 * Where a removed stretch was not exactly under the opening, short segments join its two ends, and
 * every wall that touched it, to the opening. So whatever crossed the removed stretch now crosses
 * the opening or one of the joints.
 */
export function cutOpenings(
  walls: readonly WallLine[],
  openings: readonly OpeningLine[],
): CutWalls {
  const segments = walls.flatMap(wallSegments);
  const besideWall = new Map<Segment, SnappedOpening[]>();
  const snapped = openings.map((drawn): SnappedOpening => {
    const beside = segments.filter((wall) => !isFarFrom(wall, drawn));
    const opening = { drawn, segment: snapOpening(drawn, beside), beside };
    if (beside.length > MAX_BESIDE) return opening;
    for (const wall of beside) {
      const others = besideWall.get(wall);
      if (others) others.push(opening);
      else besideWall.set(wall, [opening]);
    }
    return opening;
  });
  return {
    walls: segments.flatMap((wall) => cutSegment(wall, besideWall.get(wall) ?? [])),
    openings: snapped.map(({ drawn, segment }) => ({ id: drawn.id, segment })),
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

function snapOpening(drawn: OpeningLine, walls: readonly Segment[]): Segment {
  const from = snapPoint(drawn.from, walls);
  const to = snapPoint(drawn.to, walls);
  // An opening as short as the tolerance could collapse into a point.
  const collapsed = distance(from, to) <= EPSILON;
  return collapsed ? segment(drawn.from, drawn.to) : segment(from, to);
}

function snapPoint(point: Point, walls: readonly Segment[]): Point {
  let vertex: Point | undefined;
  let vertexDistance = OPENING_TOLERANCE;
  let closest: Segment | undefined;
  let closestDistance = OPENING_TOLERANCE;
  for (const wall of walls) {
    const d = pointSegmentDistance(point[0], point[1], wall);
    if (d > OPENING_TOLERANCE) continue;
    for (const end of endsOf(wall)) {
      const toEnd = distance(point, end);
      if (toEnd < vertexDistance || (toEnd === vertexDistance && vertex === undefined)) {
        vertex = end;
        vertexDistance = toEnd;
      }
    }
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
  if (openings.length === 0) return [wall];
  const length = distance(...endsOf(wall));
  const cuts = openings
    .map((opening) => findCut(wall, length, opening))
    .filter((cut) => cut !== null)
    .sort((a, b) => a.low - b.low);
  if (cuts.length === 0) return [wall];

  const [start, end] = endsOf(wall);
  const pieces: Segment[] = [];
  let reached = 0;
  let reachedPoint = start;
  for (const { low, high, lowEnd, highEnd } of cuts) {
    if (low > reached) addPiece(pieces, reachedPoint, lowEnd);
    if (high > reached) {
      reached = high;
      reachedPoint = highEnd;
    }
  }
  if (reached < length) addPiece(pieces, reachedPoint, end);
  return [...pieces, ...cuts.flatMap((cut) => joints(cut))];
}

function findCut(wall: Segment, length: number, opening: SnappedOpening): Cut | null {
  const { drawn, segment } = opening;
  const [a, b] = endsOf(segment);
  const alongA = project(wall, a).along;
  const alongB = project(wall, b).along;
  const low = Math.max(0, Math.min(alongA, alongB));
  const high = Math.min(length, Math.max(alongA, alongB));
  if (high - low <= EPSILON) return null;

  // The opening as it was drawn must run along the wall, close to it over the whole stretch.
  const from = project(wall, drawn.from);
  const to = project(wall, drawn.to);
  const run = to.along - from.along;
  const rise = to.across - from.across;
  if (Math.abs(run) <= Math.abs(rise)) return null;
  const isClose = (along: number) => {
    const t = Math.min(1, Math.max(0, (along - from.along) / run));
    return Math.abs(from.across + t * rise) <= OPENING_TOLERANCE + EPSILON;
  };
  if (!isClose(low) || !isClose(high)) return null;

  // A point that already exists is used as it is, so that the same place has the same coordinates.
  // Otherwise the wall stops beside the opening: it is never bent, as others may be attached to it.
  const existing = [...endsOf(wall), a, b];
  const pointNear = (along: number) => {
    const point = pointAt(wall, along);
    return existing.find((other) => distance(point, other) <= EPSILON) ?? point;
  };
  return { low, high, lowEnd: pointNear(low), highEnd: pointNear(high), opening };
}

/** What is farther neither holds an end of the opening nor touches the stretch that it replaces. */
function isFarFrom(wall: Segment, { from, to }: OpeningLine): boolean {
  // The opening can be off the wall by the tolerance, and moves along it by as much again at each end.
  const reach = 4 * OPENING_TOLERANCE;
  return (
    Math.max(wall.ax, wall.bx) < Math.min(from[0], to[0]) - reach ||
    Math.min(wall.ax, wall.bx) > Math.max(from[0], to[0]) + reach ||
    Math.max(wall.ay, wall.by) < Math.min(from[1], to[1]) - reach ||
    Math.min(wall.ay, wall.by) > Math.max(from[1], to[1]) + reach
  );
}

/** Joins to the opening what the removed stretch touched: the rest of its wall and other walls. */
function joints({ lowEnd, highEnd, opening: { segment: opening, beside } }: Cut): Segment[] {
  const removed = segment(lowEnd, highEnd);
  const touched = beside.flatMap((wall): Point[] => {
    const shared = segmentIntersection(removed, wall);
    if (shared === null) return [];
    return shared.kind === "point" ? [shared.point] : [shared.from, shared.to];
  });
  const joined: Point[] = [];
  const pieces: Segment[] = [];
  for (const point of [lowEnd, highEnd, ...touched]) {
    if (joined.some((other) => distance(point, other) <= EPSILON)) continue;
    joined.push(point);
    addPiece(pieces, point, closestOn(opening, point));
  }
  return pieces;
}

function addPiece(pieces: Segment[], a: Point, b: Point): void {
  if (distance(a, b) > EPSILON) pieces.push(segment(a, b));
}

function endsOf(s: Segment): [Point, Point] {
  return [
    [s.ax, s.ay],
    [s.bx, s.by],
  ];
}

function closestOn(s: Segment, point: Point): Point {
  const [start, end] = endsOf(s);
  const { along } = project(s, point);
  if (along <= 0) return start;
  return along >= distance(start, end) ? end : pointAt(s, along);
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
