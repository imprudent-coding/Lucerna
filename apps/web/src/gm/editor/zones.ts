import {
  crossesItself,
  distance,
  pointInPolygon,
  segment,
  segmentIntersection,
} from "@lucerna/engine";
import {
  MAX_POINTS,
  zoneSchema,
  type Point,
  type Scene,
  type Wall,
  type Zone,
} from "@lucerna/schema";
import type { Spot } from "./find.ts";

const SAME = 1e-6;

/** Closed outlines, so that what finds and attracts to walls does it for zones too. */
export const outlinesOf = (zones: readonly Zone[]): Wall[] =>
  zones.flatMap(({ id, polygon }) => {
    const [first] = polygon;
    return first ? [{ id, points: [...polygon, first] }] : [];
  });

export type ZoneProblem = "crosses" | "flat" | "tooMany";

/** Why a zone cannot have this outline. */
export function zoneProblem(polygon: readonly Point[]): ZoneProblem | null {
  if (polygon.length > MAX_POINTS) return "tooMany";
  const zone = { id: "zone", type: "indoor", polygon };
  if (polygon.length < 3 || !zoneSchema.safeParse(zone).success) return "flat";
  return crossesItself(polygon) ? "crosses" : null;
}

/** Whether a side to the next corner would cross or touch those already drawn. */
export function sideCrosses(points: readonly Point[], next: Point): boolean {
  const last = points.at(-1);
  if (!last) return false;
  const side = segment(last, next);
  return points.slice(1).some((end, index) => {
    const shared = segmentIntersection(side, segment(points[index] ?? end, end));
    if (!shared) return false;
    const isJoined =
      index === points.length - 2 || (index === 0 && points[0] && distance(points[0], next) < SAME);
    return !isJoined || shared.kind === "overlap";
  });
}

export const addZone = (scene: Scene, id: string, polygon: readonly Point[]): Scene => ({
  ...scene,
  zones: [...scene.zones, { id, type: "indoor", polygon: [...polygon] }],
});

export const withOutline = (scene: Scene, zoneId: string, polygon: Point[]): Scene => ({
  ...scene,
  zones: scene.zones.map((zone) => (zone.id === zoneId ? { ...zone, polygon } : zone)),
});

/** Adds a corner on the side of a spot, or gives the same outline if there is one already. */
export function addCorner(polygon: Point[], { index, point }: Pick<Spot, "index" | "point">) {
  const isThere = polygon.some((corner) => distance(corner, point) < SAME);
  return isThere ? polygon : polygon.toSpliced(index + 1, 0, point);
}

export const isSameOutline = (a: readonly Point[], b: readonly Point[]): boolean =>
  a.length === b.length && a.every((point) => b.some((other) => distance(point, other) < SAME));

/** The smallest zone around a point. */
export function zoneAround(zones: readonly Zone[], point: Point): Zone | null {
  const areaOf = ({ polygon }: Zone) => {
    const [xs, ys] = [polygon.map(([x]) => x), polygon.map(([, y]) => y)];
    return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  };
  const around = zones.filter(({ polygon }) => pointInPolygon(point, polygon));
  return around.sort((a, b) => areaOf(a) - areaOf(b))[0] ?? null;
}

type Corners = readonly (readonly [number, number])[];
interface LabelPlace {
  readonly point: Point;
  readonly width: number;
}

/** Half the height of the name, for the width it has when it just fits. */
const HALF_HEIGHT = 0.05;

/** Where the walls leave room from `left` to `right`, between two heights. */
function gapsBetween(
  [left, right]: readonly [number, number],
  [low, high]: readonly [number, number],
  sides: readonly (readonly [Point, Point])[],
): [number, number][] {
  const taken = sides.flatMap(([[ax, ay], [bx, by]]): [number, number][] => {
    if (Math.max(ay, by) < low || Math.min(ay, by) > high) return [];
    const xAt = (y: number) =>
      ay === by ? ax : ax + ((Math.min(Math.max(y, Math.min(ay, by)), Math.max(ay, by)) - ay) / (by - ay)) * (bx - ax); // prettier-ignore
    const [from, to] = ay === by ? [ax, bx] : [xAt(low), xAt(high)];
    return [[Math.min(from, to), Math.max(from, to)]];
  });
  const gaps: [number, number][] = [];
  let start = left;
  for (const [from, to] of taken.sort((a, b) => a[0] - b[0])) {
    if (from > start) gaps.push([start, Math.min(from, right)]);
    start = Math.max(start, to);
    if (start >= right) return gaps;
  }
  return [...gaps, [start, right]];
}

/** A place inside the zone for its name, with room on both sides up to the walls, and how much. */
export function labelPlace(
  polygon: Corners,
  walls: readonly Pick<Wall, "points">[] = [],
): LabelPlace {
  const [xs, ys] = [polygon.map(([x]) => x), polygon.map(([, y]) => y)];
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const sides = walls.flatMap(({ points }) =>
    points.slice(1).flatMap((end, index): [Point, Point][] => {
      const start = points[index] ?? end;
      const isNear =
        Math.max(start[0], end[0]) >= west &&
        Math.min(start[0], end[0]) <= east &&
        Math.max(start[1], end[1]) >= top &&
        Math.min(start[1], end[1]) <= bottom;
      return isNear ? [[start, end]] : [];
    }),
  );
  let best: LabelPlace = { point: [...(polygon[0] ?? [0, 0])], width: 0 };
  // Near the top if it is as wide there: a light is often in the middle.
  for (const part of [0.18, 0.35, 0.5, 0.65, 0.82]) {
    const y = top + (bottom - top) * part;
    const crossings = polygon
      .flatMap(([bx, by], index) => {
        const [ax, ay] = polygon.at(index - 1) ?? [bx, by];
        return ay > y !== by > y ? [ax + ((y - ay) / (by - ay)) * (bx - ax)] : [];
      })
      .sort((a, b) => a - b);
    for (let index = 0; index + 1 < crossings.length; index += 2) {
      const [left = 0, right = 0] = crossings.slice(index, index + 2);
      const half = Math.min((right - left) * HALF_HEIGHT, (bottom - top) * 0.15);
      for (const [from, to] of gapsBetween([left, right], [y - half, y + half], sides)) {
        if (to - from > best.width * 1.2) best = { point: [(from + to) / 2, y], width: to - from };
      }
    }
  }
  return best;
}
