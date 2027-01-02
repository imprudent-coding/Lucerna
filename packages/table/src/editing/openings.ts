import { distance, EPSILON } from "@lucerna/engine";
import { isOnWall, listSegments, WALL_TOLERANCE, type Opening, type Point } from "@lucerna/schema";
import {
  clampToImage,
  distanceTo,
  isSame,
  MIN_OPENING_WIDTH,
  pointAt,
  project,
  replaceById,
  stretchesOf,
  type Geometry,
  type Stretch,
} from "./geometry.ts";

/** A part of a line, as distances from its start. */
interface Interval {
  start: number;
  end: number;
}
/** The part of a wall under an opening. */
interface Cover extends Interval {
  /** The opening goes from the end of the wall towards its start. */
  reversed: boolean;
}

/** Null unless the opening runs along the stretch, within the tolerance of the scene files. */
function coverOf(opening: Opening, stretch: Stretch): Cover | null {
  const length = distance(stretch.a, stretch.b);
  if (length <= EPSILON) return null;
  const from = project(stretch, opening.from);
  const to = project(stretch, opening.to);
  const run = to.along - from.along;
  const rise = to.across - from.across;
  if (Math.abs(run) <= Math.abs(rise)) return null;
  const start = Math.max(0, Math.min(from.along, to.along));
  const end = Math.min(length, Math.max(from.along, to.along));
  if (end - start <= EPSILON) return null;
  const isClose = (along: number) =>
    Math.abs(from.across + ((along - from.along) / run) * rise) <= WALL_TOLERANCE + EPSILON;
  return isClose(start) && isClose(end) ? { start, end, reversed: run < 0 } : null;
}

export interface Host<Item extends Stretch> extends Cover {
  stretch: Item;
}

/** The stretch with the longest part of the opening, or nothing if it is off the walls. */
export function hostOf<Item extends Stretch>(
  opening: Opening,
  stretches: readonly Item[],
): Host<Item> | undefined {
  let best: Host<Item> | undefined;
  for (const stretch of stretches) {
    const cover = coverOf(opening, stretch);
    if (cover && (!best || cover.end - cover.start > best.end - best.start + EPSILON)) {
      best = { stretch, ...cover };
    }
  }
  return best;
}

export function placeOn(
  opening: Opening,
  stretch: Stretch,
  { start, end }: Interval,
  reversed: boolean,
): Opening {
  const first = pointAt(stretch, start);
  const last = pointAt(stretch, end);
  return reversed ? { ...opening, from: last, to: first } : { ...opening, from: first, to: last };
}

/** A stretch of wall that moves, by its ends. */
export interface Moved extends Stretch {
  to: Stretch;
}

/**
 * The openings after some stretches of wall moved. On a wall that becomes longer or shorter they keep
 * their width, and their place in proportion, moved aside as needed. If they no longer fit, they shrink
 * in proportion. One that stays without a wall is not there any more.
 */
export function carryOpenings(
  openings: Opening[],
  stretches: readonly (Stretch | Moved)[],
  after: Geometry,
): Opening[] {
  // prettier-ignore
  const oldSegments = toSegments(stretches);
  const onMoved = new Map<Moved, { opening: Opening; host: Host<Stretch> }[]>();
  for (const opening of openings) {
    if (!isOnWall(opening, oldSegments)) continue;
    const host = hostOf(opening, stretches);
    if (!host || !("to" in host.stretch)) continue;
    const group = onMoved.get(host.stretch);
    if (group) group.push({ opening, host });
    else onMoved.set(host.stretch, [{ opening, host }]);
  }

  const placed = new Map<string, Opening | undefined>();
  for (const [{ a, b, to }, group] of onMoved) {
    const [x, y] = [to.a[0] - a[0], to.a[1] - a[1]];
    if (isSame([b[0] + x, b[1] + y], to.b)) {
      const move = (point: Point) => clampToImage([point[0] + x, point[1] + y], after.image);
      for (const { opening } of group) {
        placed.set(opening.id, { ...opening, from: move(opening.from), to: move(opening.to) });
      }
      continue;
    }
    group.sort((one, other) => one.host.start - other.host.start);
    const length = distance(to.a, to.b);
    const intervals = layOut(group.map(({ host }) => host), distance(a, b), length); // prettier-ignore
    for (const [index, { opening, host }] of group.entries()) {
      const interval = intervals[index];
      const fits = interval && interval.end - interval.start >= MIN_OPENING_WIDTH;
      placed.set(opening.id, fits ? placeOn(opening, to, interval, host.reversed) : undefined);
    }
  }
  const carried = openings.flatMap((opening) =>
    placed.has(opening.id) ? (placed.get(opening.id) ?? []) : opening,
  );
  return keepOnWalls(openings, stretches, carried, after);
}

const toSegments = (stretches: readonly Stretch[]) =>
  Float64Array.from(stretches.flatMap(({ a, b }) => [...a, ...b]));

/** The intervals are sorted, on a line that changes length. */
function layOut(intervals: readonly Interval[], before: number, after: number): Interval[] {
  const scale = after / before;
  const total = intervals.reduce((sum, { start, end }) => sum + end - start, 0);
  const overlap = intervals.some(({ start }, i) => start < (intervals[i - 1]?.end ?? 0) - EPSILON);
  if (overlap || total > after) {
    return intervals.map(({ start, end }) => ({ start: start * scale, end: end * scale }));
  }
  let free = 0;
  const laid = intervals.map(({ start, end }) => {
    const width = end - start;
    const wanted = Math.max(free, ((start + end) / 2) * scale - width / 2);
    free = wanted + width;
    return { start: wanted, end: free };
  });
  let limit = after;
  for (const interval of laid.toReversed()) {
    const excess = Math.max(0, interval.end - limit);
    interval.start = Math.max(0, interval.start - excess);
    interval.end -= excess;
    limit = interval.start;
  }
  return laid;
}

/**
 * Takes away the openings that were on a wall and have none now. One that still has a wall under half of
 * it or more becomes as long as that part. Those already off the walls stay as they are.
 */
export function keepOnWalls(
  before: readonly Opening[],
  oldStretches: readonly Stretch[],
  openings: Opening[],
  { walls }: Pick<Geometry, "walls">,
): Opening[] {
  const segments = listSegments(walls);
  const old = new Map(before.map((opening) => [opening.id, opening]));
  const oldSegments = toSegments(oldStretches);
  let stretches: Stretch[] | undefined;
  return openings.flatMap((opening) => {
    if (isOnWall(opening, segments)) return opening;
    const previous = old.get(opening.id);
    if (previous && !isOnWall(previous, oldSegments)) return opening;
    stretches ??= walls.flatMap(({ points }) => stretchesOf(points));
    const host = hostOf(opening, stretches);
    const width = host ? host.end - host.start : 0;
    if (!host || width < MIN_OPENING_WIDTH) return [];
    if (width < distance(opening.from, opening.to) / 2) return [];
    return placeOn(opening, host.stretch, host, host.reversed);
  });
}

/** The parts of the stretch without openings. */
function freeParts(stretch: Stretch, openings: readonly Opening[]): Interval[] {
  const taken = openings
    .map((opening) => coverOf(opening, stretch))
    .filter((cover) => cover !== null)
    .sort((a, b) => a.start - b.start);
  const free: Interval[] = [];
  let reached = 0;
  for (const { start, end } of taken) {
    if (start > reached) free.push({ start: reached, end: start });
    reached = Math.max(reached, end);
  }
  const length = distance(stretch.a, stretch.b);
  if (reached < length) free.push({ start: reached, end: length });
  return free;
}

/** The place of that width with its center closest to the one asked for. */
function fit(parts: readonly Interval[], center: number, width: number): Interval | undefined {
  let best: Interval | undefined;
  let bestDistance = Infinity;
  for (const { start, end } of parts) {
    if (end - start < width - EPSILON) continue;
    const from = Math.max(start, Math.min(end - width, center - width / 2));
    const moved = Math.abs(from + width / 2 - center);
    if (moved < bestDistance) {
      best = { start: from, end: Math.min(end, from + width) };
      bestDistance = moved;
    }
  }
  return best;
}

type WithoutEnds<Any> = Any extends Opening ? Omit<Any, "from" | "to"> : never;
export type NewOpening = WithoutEnds<Opening>;

export type Inserted<Scene> =
  | { ok: true; scene: Scene }
  /** `taken`: there is an opening at that point. `too_narrow`: between walls and openings there is less room. */
  | { ok: false; reason: "no_wall" | "taken" | "too_narrow" };

/**
 * Puts an opening on the wall nearest to a point, at most `reach` pixels from it. It is centered on the
 * point, or moved along the wall as little as it takes to fit. Lengths are in pixels of the image.
 */
export function insertOpening<Scene extends Geometry>(
  scene: Scene,
  point: Point,
  { opening, width, reach }: { opening: NewOpening; width: number; reach: number },
): Inserted<Scene> {
  const near = scene.walls
    .flatMap(({ points }) => stretchesOf(points))
    .map((stretch) => ({ stretch, distance: distanceTo(stretch, point) }))
    .filter((item) => item.distance <= reach && !isSame(item.stretch.a, item.stretch.b))
    .sort((a, b) => a.distance - b.distance);
  const closest = near[0];
  if (!closest) return { ok: false, reason: "no_wall" };

  // At a corner two walls are equally near.
  let reason: "taken" | "too_narrow" = "too_narrow";
  for (const { stretch, distance: away } of near) {
    if (away > closest.distance + EPSILON) break;
    const length = distance(stretch.a, stretch.b);
    const center = Math.min(length, Math.max(0, project(stretch, point).along));
    const free = freeParts(stretch, scene.openings);
    const here = free.filter(({ start, end }) => center >= start && center <= end);
    if (here.length === 0) reason = "taken";
    const place = fit(here, center, Math.max(width, MIN_OPENING_WIDTH));
    if (!place) continue;
    const added = placeOn({ ...opening, from: [0, 0], to: [0, 0] }, stretch, place, false);
    return { ok: true, scene: { ...scene, openings: [...scene.openings, added] } };
  }
  return { ok: false, reason };
}

/** The opening with its wall and the room around it, or nothing if it is off the walls. */
function findPlace(scene: Geometry, id: string) {
  const opening = scene.openings.find((other) => other.id === id);
  const host =
    opening && hostOf(opening, scene.walls.flatMap(({ points }) => stretchesOf(points))); // prettier-ignore
  if (!host) return undefined;
  const others = scene.openings.filter((other) => other !== opening);
  return { opening, host, free: freeParts(host.stretch, others) };
}

/** Moves its center as near as possible to a point, along the same straight wall. */
export function slideOpening<Scene extends Geometry>(
  scene: Scene,
  id: string,
  center: Point,
): Scene {
  const place = findPlace(scene, id);
  if (!place) return scene;
  const { opening, host, free } = place;
  const to = fit(free, project(host.stretch, center).along, host.end - host.start);
  if (!to || Math.abs(to.start - host.start) <= EPSILON) return scene;
  const moved = placeOn(opening, host.stretch, to, host.reversed);
  return { ...scene, openings: replaceById(scene.openings, moved) };
}

/** Moves one end along the wall, up to the next opening or corner. The other end stays. */
export function resizeOpening<Scene extends Geometry>(
  scene: Scene,
  id: string,
  end: "from" | "to",
  point: Point,
): Scene {
  const place = findPlace(scene, id);
  if (!place) return scene;
  const { opening, host, free } = place;
  const middle = (host.start + host.end) / 2;
  const room = free.find((part) => part.start <= middle && part.end >= middle);
  if (!room) return scene;
  const along = project(host.stretch, point).along;
  const isFirst = (end === "from") !== host.reversed;
  const to = isFirst
    ? { start: Math.max(room.start, Math.min(host.end - MIN_OPENING_WIDTH, along)), end: host.end }
    : { start: host.start, end: Math.min(room.end, Math.max(host.start + MIN_OPENING_WIDTH, along)) }; // prettier-ignore
  const resized = placeOn(opening, host.stretch, to, host.reversed);
  return { ...scene, openings: replaceById(scene.openings, resized) };
}
