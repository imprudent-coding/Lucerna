import { distance, EPSILON, segment, segmentIntersection } from "@lucerna/engine";
import { WALL_TOLERANCE, type Point } from "@lucerna/schema";
import {
  clampToImage,
  closestPoint,
  distanceTo,
  isSame,
  project,
  stretchesOf,
  type Geometry,
  type NewId,
  type Stretch,
} from "./geometry.ts";

/** An existing wall along one side of the room. */
interface Run {
  stretch: Stretch;
  first: Point;
  last: Point;
  start: number;
  end: number;
}

/**
 * Adds the walls of a rectangle between two opposite corners. Where a wall already runs within 2 pixels
 * of a side, it is used: new walls only fill what is missing, up to the existing ones.
 */
export function addRoom<Scene extends Geometry>(
  scene: Scene,
  corner: Point,
  opposite: Point,
  newId: NewId,
): Scene {
  const [x0, y0] = clampToImage(corner, scene.image);
  const [x1, y1] = clampToImage(opposite, scene.image);
  // Otherwise opposite sides would take each other's walls.
  if (Math.min(Math.abs(x1 - x0), Math.abs(y1 - y0)) <= 2 * WALL_TOLERANCE) return scene;
  const corners: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]; // prettier-ignore
  const existing = scene.walls.flatMap(({ points }) => stretchesOf(points));
  const sides = stretchesOf([...corners, [x0, y0]]).map((side) => {
    const length = distance(side.a, side.b);
    const runs = existing.flatMap((stretch) => runAlong(side, length, stretch) ?? []);
    runs.sort((one, other) => one.start - other.start || other.end - one.end);
    return { side, length, runs };
  });

  const added: Stretch[] = [];
  const add = (a: Point, b: Point) => {
    if (!isSame(a, b)) added.push({ a, b });
  };
  /** Where the sides meet: on the existing wall of the next side or of the one before, if there is one. */
  const meeting = corners.map((point, index) => {
    const next = sides[index];
    const previous = sides[(index + 3) % 4];
    const after = next?.runs.find(({ start }) => start <= EPSILON)?.stretch;
    const before = previous?.runs.find(({ end }) => end >= previous.length - EPSILON)?.stretch;
    const afterPoint = after && nearestOn(after, point);
    const beforePoint = before && nearestOn(before, point);
    // Two existing walls near the same corner may not touch each other.
    if (after && before && afterPoint && beforePoint && !touch(after, before)) {
      add(beforePoint, closestPoint(after, beforePoint));
    }
    return afterPoint ?? beforePoint ?? point;
  });
  for (const [index, { length, runs }] of sides.entries()) {
    const from = meeting[index];
    const to = meeting[(index + 1) % 4];
    if (!from || !to) continue;
    let last: Run | undefined;
    for (const run of runs) {
      if (!last && run.start > EPSILON) add(from, run.first);
      if (last && run.end <= last.end) continue;
      if (last && !touch(last.stretch, run.stretch)) {
        add(last.last, closestPoint(run.stretch, last.last));
      }
      last = run;
    }
    if (!last) add(from, to);
    else if (last.end < length - EPSILON) add(last.last, to);
  }
  if (added.length === 0) return scene;
  const walls = added.map(({ a, b }) => ({ id: newId(), points: [[...a], [...b]] as Point[] }));
  return { ...scene, walls: [...scene.walls, ...walls] };
}

/** Null unless the wall is beside the line for some length, and close to it there. */
function runAlong(side: Stretch, length: number, stretch: Stretch): Run | null {
  let first = { point: stretch.a, ...project(side, stretch.a) };
  let last = { point: stretch.b, ...project(side, stretch.b) };
  if (first.along > last.along) [first, last] = [last, first];
  const start = Math.max(0, first.along);
  const end = Math.min(length, last.along);
  const run = last.along - first.along;
  const rise = last.across - first.across;
  if (end - start <= EPSILON || run <= Math.abs(rise)) return null;
  const isClose = (along: number) =>
    Math.abs(first.across + ((along - first.along) / run) * rise) <= WALL_TOLERANCE;
  if (!isClose(start) || !isClose(end)) return null;
  return { stretch, first: first.point, last: last.point, start: first.along, end: last.along };
}

/** An end of the wall if it is near the point, or else the closest place on it. */
function nearestOn(stretch: Stretch, point: Point): Point {
  const ends = [stretch.a, stretch.b].filter((end) => distance(end, point) <= WALL_TOLERANCE);
  ends.sort((a, b) => distance(a, point) - distance(b, point));
  const end = ends[0];
  // A point of the room that is already on the wall stays where it is.
  if (distanceTo(stretch, point) <= EPSILON) return end && isSame(end, point) ? end : point;
  return end ?? closestPoint(stretch, point);
}

const touch = (a: Stretch, b: Stretch): boolean =>
  segmentIntersection(segment(a.a, a.b), segment(b.a, b.b)) !== null;
