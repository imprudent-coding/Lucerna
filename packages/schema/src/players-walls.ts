import { samePoint, type Light, type Opening, type Point, type Wall } from "./geometry.ts";
import { MAX_OPENINGS } from "./limits.ts";
import { WALL_TOLERANCE } from "./opening-on-wall.ts";
import {
  distance,
  distanceToSegment,
  runAlong,
  touch,
  TOUCHING,
  type Alongside,
  type Segment,
} from "./segments.ts";

/** Directions closer than this are the same, in radians: the difference comes from rounding. */
const SAME_ANGLE = 1e-9;

/** Vertices that one wall can lose: it only bounds the work on maps drawn to be slow. */
const MAX_LOST = 100;

/**
 * Bounds of the same kind on pairs of things, far above any real map. Beyond the first, a secret door
 * is a wall just as it was drawn; beyond the others, the pieces of wall stay as they were drawn.
 */
const MAX_WALLS_BESIDE_DOORS = 50_000;
const MAX_COMPARISONS = 50_000_000;
const MAX_CLOSE_PAIRS = 500_000;

/**
 * What secret doors can make of the other openings: how many pieces, and how many pairs are compared. Past them the
 * openings that remain are left out, so they look and work as wall.
 */
const MAX_VISIBLE_OPENINGS = 2 * MAX_OPENINGS;
const MAX_OPENING_COMPARISONS = 1_000_000;

/** Walls along one secret door, again far above any real map. Beyond it, they count only one by one. */
const MAX_CHAINED = 100;

interface Geometry {
  walls: readonly Wall[];
  openings: readonly Opening[];
  lights: readonly Light[];
}
type VisibleOpening = Exclude<Opening, { type: "secret_door" }>;

/** The walls for the players, with what they were made from. */
export interface PlayersWalls {
  readonly source: string;
  readonly pieces: readonly Segment[];
}

/**
 * The slow part of the players' view, which changes only with walls, openings and lights. The server
 * can keep it and give it to `toPlayersView`. `previous` is returned if it is still right.
 */
export function toPlayersWalls(scene: Geometry, previous?: PlayersWalls): PlayersWalls {
  const source = JSON.stringify([
    scene.walls.map(({ points }) => points),
    scene.openings.map(({ type, from, to }) => [type, from, to]),
    scene.lights.map(({ position }) => position),
  ]);
  return previous?.source === source ? previous : { source, pieces: makePieces(scene) };
}

/**
 * The walls for the players, as straight pieces, with the secret doors turned into wall. Pieces that
 * continue each other become one, whether a secret door is near or not, and the result is sorted.
 */
function makePieces({ walls, openings, lights }: Geometry): Segment[] {
  const drawn = joinAligned(
    walls.flatMap(({ points }) =>
      points.slice(1).map((point, index) => copySegment(points[index] ?? point, point)),
    ),
  );
  let besideDoors = 0;
  const added = openings
    .filter(({ type }) => type === "secret_door")
    .flatMap(({ from, to }) => {
      const door = copySegment(from, to);
      const walls = drawn.filter((wall) => isBeside(wall, door));
      besideDoors += walls.length;
      return besideDoors > MAX_WALLS_BESIDE_DOORS ? [door] : fillGaps(door, walls);
    });
  return straighten(joinAligned([...drawn, ...added]), openings.filter(isVisible), lights);
}

/** The result is kept while the scene can change, so it shares no point with it. */
function copySegment(from: Point, to: Point): Segment {
  return [
    [from[0], from[1]],
    [to[0], to[1]],
  ];
}

/**
 * The doors and windows for the players, without the stretches that a secret door also takes: there
 * the secret door blocks, and the players must see wall.
 */
export function playersOpenings(openings: readonly Opening[]): PlayersOpenings {
  const secrets = openings
    .filter((opening) => !isVisible(opening))
    .map(({ from, to }): Segment => [from, to]);
  const pieces: VisibleOpening[] = [];
  let comparisons = 0;
  for (const opening of openings.filter(isVisible)) {
    let stretches: Segment[] = [[opening.from, opening.to]];
    for (const secret of secrets) {
      comparisons += stretches.length;
      if (comparisons > MAX_OPENING_COMPARISONS) return { pieces, isComplete: false };
      stretches = stretches.flatMap((stretch) => cutOut(stretch, secret));
    }
    if (pieces.length + stretches.length > MAX_VISIBLE_OPENINGS) return { pieces, isComplete: false }; // prettier-ignore
    for (const [from, to] of stretches) pieces.push({ ...opening, from, to });
  }
  return { pieces, isComplete: true };
}

export interface PlayersOpenings {
  readonly pieces: readonly VisibleOpening[];
  /** False if some are missing, because there would be too many. */
  readonly isComplete: boolean;
}

function isVisible(opening: Opening): opening is VisibleOpening {
  return opening.type !== "secret_door";
}

function cutOut(stretch: Segment, secret: Segment): Segment[] {
  // Both can be off the same wall by the tolerance, on opposite sides.
  const cut = runAlong(stretch, secret, 2 * WALL_TOLERANCE);
  if (!cut) return [stretch];
  const [from, to] = stretch;
  // What is no wider than the imprecision of both is not a door.
  const rest: Segment[] = [];
  if (cut.start > 2 * WALL_TOLERANCE) rest.push([from, onLine(stretch, cut.first, cut.start)]);
  if (distance(from, to) - cut.end > 2 * WALL_TOLERANCE) {
    rest.push([onLine(stretch, cut.last, cut.end), to]);
  }
  return rest;
}

/**
 * The place of an end of a secret door on the opening that it shortens. The end itself can be off that
 * line, which would tell that something else is there, and so would decimals among whole pixels.
 */
function onLine([from, to]: Segment, end: Point, along: number): Point {
  const isOnIt = distanceToSegment(end, [from, to]) <= TOUCHING;
  const t = along / distance(from, to);
  const point: Point = isOnIt
    ? end
    : [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])];
  const isWhole = [...from, ...to].every(Number.isInteger);
  return isWhole ? [Math.round(point[0]), Math.round(point[1])] : point;
}

/**
 * The pieces of wall that are missing along a secret door. They go from one wall end to the next, so
 * that they bring no coordinates of their own; the door gives an end only where there is no wall.
 */
function fillGaps(door: Segment, walls: readonly Segment[]): Segment[] {
  const along = walls
    .map((wall) => runAlong(door, wall, WALL_TOLERANCE))
    .filter((wall) => wall !== null)
    .sort((a, b) => a.start - b.start);
  const length = distance(...door);
  // Most doors are put on a wall that is whole. They add nothing, so the view is the one without them.
  if (isCovered(along, length)) return [];
  // A door that ends halfway between two wall ends joins them.
  const pieces = door.flatMap((end) => {
    const [first, ...others] = nearestVertices(end, walls);
    return first ? others.map((other): Segment => [first, other]) : [];
  });
  if (along.length === 0) return [...pieces, closeEnds(door, walls)];

  let previous: Alongside | undefined;
  let index = 0;
  while (index < along.length && (previous?.end ?? 0) < length) {
    // Of the walls that start before the point reached, the one that goes farthest, or the next one.
    const reached = previous?.end ?? 0;
    let next = along[index++];
    for (let wall = along[index]; wall && wall.start <= reached; wall = along[++index]) {
      if (!next || wall.end > next.end) next = wall;
    }
    if (!next || next.end <= reached) continue;
    if (previous) {
      if (!touch(previous.segment, next.segment)) pieces.push([previous.last, next.first]);
    } else if (next.start > 0) {
      pieces.push([closeEnd(door[0], next.first, walls), next.first]);
    } else {
      pieces.push(...attach(door[0], next.segment, walls));
    }
    previous = next;
  }
  if (previous && previous.end < length) {
    pieces.push([previous.last, closeEnd(door[1], previous.last, walls)]);
  } else if (previous) {
    pieces.push(...attach(door[1], previous.segment, walls));
  }
  return pieces;
}

/** Whether walls that touch each other run from one end of the line to the other, without any gap. */
function isCovered(along: readonly Alongside[], length: number): boolean {
  if (along.some(({ start, end }) => start <= TOUCHING && end >= length - TOUCHING)) return true;
  if (along.length > MAX_CHAINED) return false;
  const waiting = new Set(along);
  const reached = along.filter(({ start }) => start <= TOUCHING);
  for (const wall of reached) {
    if (wall.end >= length - TOUCHING) return true;
    waiting.delete(wall);
    for (const other of waiting) {
      if (!touch(wall.segment, other.segment)) continue;
      waiting.delete(other);
      reached.push(other);
    }
  }
  return false;
}

/** A quick test on the rectangles around them, as most walls are far from the door. */
function isBeside([a, b]: Segment, [c, d]: Segment): boolean {
  return (
    Math.max(a[0], b[0]) >= Math.min(c[0], d[0]) - WALL_TOLERANCE &&
    Math.min(a[0], b[0]) <= Math.max(c[0], d[0]) + WALL_TOLERANCE &&
    Math.max(a[1], b[1]) >= Math.min(c[1], d[1]) - WALL_TOLERANCE &&
    Math.min(a[1], b[1]) <= Math.max(c[1], d[1]) + WALL_TOLERANCE
  );
}

function closeEnds([from, to]: Segment, walls: readonly Segment[]): Segment {
  const closedTo = closeEnd(to, from, walls);
  const closedFrom = closeEnd(from, closedTo, walls);
  return samePoint(closedFrom, closedTo) ? [from, to] : [closedFrom, closedTo];
}

/** Moves the end of a piece that almost touches a wall, as light would show the crack. */
function closeEnd(end: Point, other: Point, walls: readonly Segment[]): Point {
  const [vertex] = nearestVertices(end, walls);
  if (vertex) return vertex;
  const [near] = walls
    .map((wall) => ({ wall, distance: distanceToSegment(end, wall) }))
    .filter((item) => item.distance <= WALL_TOLERANCE)
    .sort((a, b) => a.distance - b.distance);
  return (near && stepOnto(near.wall, end, other)) ?? end;
}

/**
 * The end of a door lies beside a wall, but the closest vertex can be that of another wall. The piece
 * between the two, if they do not touch.
 */
function attach(end: Point, wall: Segment, walls: readonly Segment[]): Segment[] {
  const [vertex] = nearestVertices(end, walls);
  if (!vertex || distanceToSegment(vertex, wall) <= TOUCHING) return [];
  const wallEnd = wall.find((point) => distance(point, vertex) <= 2 * WALL_TOLERANCE);
  const point = wallEnd ?? stepOnto(wall, vertex, vertex);
  return point ? [[vertex, point]] : [];
}

/** The closest wall ends within the tolerance: more than one only at the same distance. */
function nearestVertices(end: Point, walls: readonly Segment[]): Point[] {
  const near = walls
    .flat()
    .map((point) => ({ point, distance: distance(point, end) }))
    .filter((item) => item.distance <= WALL_TOLERANCE);
  const closest = Math.min(...near.map((item) => item.distance));
  return near
    .filter((item) => item.distance <= closest + TOUCHING)
    .map(({ point }) => point)
    .sort(comparePoints);
}

/**
 * The closest point to `end` from which a piece to `other` touches the wall. It is whole pixels away,
 * because the exact place on a slanted wall would have telling decimals.
 */
function stepOnto(wall: Segment, end: Point, other: Point): Point | undefined {
  return WHOLE_STEPS.map(([x, y]): Point => [end[0] + x, end[1] + y]).find(
    (point) => !samePoint(point, other) && touch([other, point], wall),
  );
}

const STEPS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5];
/** From the shortest. Five pixels are enough to cross a wall twice the tolerance away. */
const WHOLE_STEPS: readonly Point[] = STEPS.flatMap((x) => STEPS.map((y): Point => [x, y])).sort(
  (a, b) => Math.hypot(...a) - Math.hypot(...b),
);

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

function toStretch([a, b]: Segment): Stretch {
  const [from, to] = comparePoints(a, b) < 0 ? [a, b] : [b, a];
  const length = distance(from, to);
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

/** Joins the pieces on the same line that touch or overlap, and sorts all of them. */
function joinAligned(pieces: readonly Segment[]): Segment[] {
  const stretches = pieces.filter(([from, to]) => !samePoint(from, to)).map(toStretch);
  return groupBy(stretches, ({ angle }) => angle, SAME_ANGLE)
    .flatMap((parallel) => groupBy(parallel, ({ offset }) => offset, TOUCHING))
    .flatMap(joinStretches)
    .sort(comparePieces);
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

function joinStretches(stretches: Stretch[]): Segment[] {
  const joined: Stretch[] = [];
  for (const stretch of stretches.toSorted((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (!last || stretch.start > last.end + TOUCHING) {
      joined.push({ ...stretch });
    } else if (stretch.end > last.end) {
      last.to = stretch.to;
      last.end = stretch.end;
    }
  }
  return joined.map(({ from, to }) => [from, to]);
}

/**
 * Removes the vertices between two pieces that are almost on a line, as when a slanted wall was drawn
 * in parts on whole pixels. A wall moves by at most the tolerance, and only if it stays attached to
 * what touched it and no light can change side.
 */
function straighten(
  pieces: readonly Segment[],
  openings: readonly VisibleOpening[],
  lights: readonly Light[],
): Segment[] {
  const touching = findTouching(pieces);
  if (!touching) return [...pieces];
  const keyOf = (point: Point) => point.join();
  /** The current pieces, each with the vertices it has lost. */
  const current = new Map<Segment, readonly Point[]>(pieces.map((piece) => [piece, []]));
  const atVertex = new Map<string, Segment[]>();
  for (const piece of pieces) {
    for (const point of piece) {
      const others = atVertex.get(keyOf(point));
      if (others) others.push(piece);
      else atVertex.set(keyOf(point), [piece]);
    }
  }
  const replaceAt = (point: Point, old: Segment, joined: Segment) => {
    const others = atVertex.get(keyOf(point)) ?? [];
    atVertex.set(keyOf(point), [...others.filter((piece) => piece !== old), joined]);
  };
  const openingEnds = openings.flatMap(({ from, to }) => [from, to]);

  for (const vertex of pieces.flat()) {
    const [a, b, third] = atVertex.get(keyOf(vertex)) ?? [];
    if (!a || !b || third) continue;
    const from = samePoint(a[0], vertex) ? a[1] : a[0];
    const to = samePoint(b[0], vertex) ? b[1] : b[0];
    if (samePoint(from, to)) continue;
    const joined: Segment = comparePoints(from, to) < 0 ? [from, to] : [to, from];

    const isNear = (point: Point) => distanceToSegment(point, joined) <= WALL_TOLERANCE;
    const lost = [vertex, ...(current.get(a) ?? []), ...(current.get(b) ?? [])];
    if (lost.length > MAX_LOST || !lost.every(isNear)) continue;
    if (lights.some(({ position }) => isNear(position))) continue;
    const wasNear = (point: Point) =>
      [a, b].some((piece) => distanceToSegment(point, piece) <= WALL_TOLERANCE);
    if (openingEnds.some((end) => wasNear(end) && !isNear(end))) continue;
    const attached = new Set([...(touching.get(a) ?? []), ...(touching.get(b) ?? [])]);
    attached.delete(a);
    attached.delete(b);
    if (![...attached].every((piece) => touch(piece, joined))) continue;

    current.delete(a);
    current.delete(b);
    current.set(joined, lost);
    touching.set(joined, attached);
    for (const piece of attached) {
      const others = touching.get(piece);
      others?.delete(a);
      others?.delete(b);
      others?.add(joined);
    }
    atVertex.delete(keyOf(vertex));
    replaceAt(from, a, joined);
    replaceAt(to, b, joined);
  }
  return [...current.keys()].sort(comparePieces);
}

/** What each piece touches, or null if it takes too long. The pieces are sorted, so the first point of each is the leftmost. */
function findTouching(pieces: readonly Segment[]): Map<Segment, Set<Segment>> | null {
  const touching = new Map(pieces.map((piece) => [piece, new Set<Segment>()]));
  let comparisons = 0;
  let closePairs = 0;
  for (const [index, a] of pieces.entries()) {
    const top = Math.min(a[0][1], a[1][1]) - TOUCHING;
    const bottom = Math.max(a[0][1], a[1][1]) + TOUCHING;
    for (let next = index + 1; next < pieces.length; next++) {
      const b = pieces[next];
      if (!b || b[0][0] > a[1][0] + TOUCHING) break;
      if (++comparisons > MAX_COMPARISONS) return null;
      if (Math.max(b[0][1], b[1][1]) < top || Math.min(b[0][1], b[1][1]) > bottom) continue;
      if (++closePairs > MAX_CLOSE_PAIRS) return null;
      if (!touch(a, b)) continue;
      touching.get(a)?.add(b);
      touching.get(b)?.add(a);
    }
  }
  return touching;
}

function comparePieces(a: Segment, b: Segment): number {
  return comparePoints(a[0], b[0]) || comparePoints(a[1], b[1]);
}

function comparePoints(a: Point, b: Point): number {
  return a[0] - b[0] || a[1] - b[1];
}
