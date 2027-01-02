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

/** A place inside the zone for its name, with room on both sides, and how much. */
export function labelPlace(polygon: readonly (readonly [number, number])[]): {
  point: Point;
  width: number;
} {
  const ys = polygon.map(([, y]) => y);
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  let best: { point: Point; width: number } = { point: [...(polygon[0] ?? [0, 0])], width: 0 };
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
      if (right - left > best.width * 1.2) {
        best = { point: [(left + right) / 2, y], width: right - left };
      }
    }
  }
  return best;
}
