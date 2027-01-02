import { distance, pointSegmentDistance, segment, type Point as Place } from "@lucerna/engine";
import type { Light, Opening, Point, Scene, Wall, Zone } from "@lucerna/schema";
import { circleHandle, radiusOf, type LightCircle } from "./lights.ts";
import { outlinesOf } from "./zones.ts";

type Walls = Pick<Scene, "walls">;

/** A place on a wall, between its points `index` and `index + 1`. */
export interface Spot {
  readonly wallId: string;
  readonly index: number;
  readonly point: Point;
}

export type Found =
  | { readonly kind: "corner"; readonly point: Point; readonly spot: Spot }
  | { readonly kind: "wall"; readonly spot: Spot };

function closestOn(a: Point, b: Point, [x, y]: Place): Point {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  if (length === 0) return a;
  const part = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / length));
  return [a[0] + dx * part, a[1] + dy * part];
}

/** The place on the walls nearest to a point. */
export function findSpot({ walls }: Walls, point: Place, reach: number): Spot | null {
  let best: { wall: Wall; index: number; away: number } | null = null;
  for (const wall of walls) {
    for (let index = 0; index + 1 < wall.points.length; index++) {
      const [a, b] = [wall.points[index], wall.points[index + 1]];
      if (!a || !b) continue;
      const away = pointSegmentDistance(point[0], point[1], segment(a, b));
      if (away <= reach && (!best || away < best.away)) best = { wall, index, away };
    }
  }
  if (!best) return null;
  const { wall, index } = best;
  const [a, b] = [wall.points[index], wall.points[index + 1]];
  return a && b ? { wallId: wall.id, index, point: closestOn(a, b, point) } : null;
}

/**
 * What is under the pointer: a corner if one is near, or else a wall. The middle third of a segment is
 * always the wall, or a short one could not be grabbed.
 */
export function findAt(scene: Walls, point: Place, reach: number): Found | null {
  let corner: { point: Point; away: number } | null = null;
  for (const { points } of scene.walls) {
    for (const other of points) {
      const away = distance(other, point);
      if (away <= reach && (!corner || away < corner.away)) corner = { point: other, away };
    }
  }
  const spot = findSpot(scene, point, reach);
  if (!spot) return null;
  if (!corner) return { kind: "wall", spot };
  const wall = scene.walls.find(({ id }) => id === spot.wallId);
  const [a, b] = [wall?.points[spot.index], wall?.points[spot.index + 1]];
  const third = a && b ? distance(a, b) / 3 : 0;
  const isInMiddle = a && b && distance(spot.point, a) > third && distance(spot.point, b) > third;
  return isInMiddle ? { kind: "wall", spot } : { kind: "corner", point: corner.point, spot };
}

type Elements = Pick<Scene, "walls" | "openings">;

export type FoundElement =
  | Found
  | { readonly kind: "opening"; readonly opening: Opening; readonly point: Point }
  | {
      readonly kind: "end";
      readonly opening: Opening;
      readonly end: "from" | "to";
      readonly point: Point;
    };

/** The opening nearest to a point. */
export function findOpening(
  openings: readonly Opening[],
  [x, y]: Place,
  reach: number,
): Opening | null {
  let best: { opening: Opening; away: number } | null = null;
  for (const opening of openings) {
    const away = pointSegmentDistance(x, y, segment(opening.from, opening.to));
    if (away <= reach && (!best || away < best.away)) best = { opening, away };
  }
  return best?.opening ?? null;
}

/**
 * As `findAt`, with the openings, which come before their wall. Those that are selected can be taken by
 * an end too. In the middle third it is always the whole opening, and a corner comes before the rest of it.
 */
export function findElementAt(
  scene: Elements,
  place: Place,
  reach: number,
  selected: ReadonlySet<string>,
): FoundElement | null {
  const found = findAt(scene, place, reach);
  const near = findOpening(scene.openings, place, reach);
  const chosen = findOpening(scene.openings.filter(({ id }) => selected.has(id)), place, reach); // prettier-ignore
  const opening = chosen ?? near;
  if (!opening) return found;
  const point = closestOn(opening.from, opening.to, place);
  const third = distance(opening.from, opening.to) / 3;
  const [toFrom, toTo] = [distance(point, opening.from), distance(point, opening.to)];
  if (toFrom > third && toTo > third) return { kind: "opening", opening, point };
  const end = toFrom <= toTo ? "from" : "to";
  if (chosen && distance(place, opening[end]) <= reach) {
    return { kind: "end", opening, end, point: opening[end] };
  }
  return found?.kind === "corner" ? found : { kind: "opening", opening, point };
}

/** The walls with all their points in a rectangle. */
export function wallIdsInside(
  { walls }: Walls,
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
): string[] {
  const isInside = ([px, py]: Point) => px >= x && px <= x + width && py >= y && py <= y + height;
  return walls.filter(({ points }) => points.every(isInside)).map(({ id }) => id);
}

/** What is there of every kind, if the whole of it is. The circles of a light do not count. */
export const idsInside = (
  { walls, openings, lights, zones }: Pick<Scene, "walls" | "openings" | "lights" | "zones">,
  rect: Parameters<typeof wallIdsInside>[1],
): string[] => [
  ...wallIdsInside({ walls }, rect),
  ...wallIdsInside({ walls: openings.map(({ id, from, to }) => ({ id, points: [from, to] })) }, rect), // prettier-ignore
  ...wallIdsInside({ walls: lights.map(({ id, position }) => ({ id, points: [position] })) }, rect),
  ...wallIdsInside({ walls: outlinesOf(zones) }, rect),
];

/** In pixels. */
export const lengthOf = (points: readonly Point[]): number =>
  points.slice(1).reduce((sum, point, index) => sum + distance(points[index] ?? point, point), 0);

/** The walls with a point there. */
export const countAt = ({ walls }: Walls, corner: Point): number =>
  walls.filter(({ points }) => points.some((point) => distance(point, corner) < 1e-6)).length;

export type FoundAny =
  | FoundElement
  | { readonly kind: "light"; readonly light: Light; readonly point: Point }
  /** The edge of the bright or of the dim light of a selected light. */
  | {
      readonly kind: "circle";
      readonly light: Light;
      readonly circle: LightCircle;
      readonly point: Point;
    }
  /** On the side of a zone that starts at `index`, or on the corner with that index. */
  | {
      readonly kind: "zone" | "zoneCorner";
      readonly zone: Zone;
      readonly index: number;
      readonly point: Point;
    };

/** The corner or the side of a zone under the pointer. */
function findZone(zones: readonly Zone[], place: Place, reach: number): FoundAny | null {
  const found = findAt({ walls: outlinesOf(zones) }, place, reach);
  const zone = zones.find(({ id }) => id === found?.spot.wallId);
  if (!found || !zone) return null;
  if (found.kind === "wall") return { kind: "zone", zone, ...found.spot };
  const { point } = found;
  // Two zones can share a corner.
  const index = zone.polygon.findIndex((corner) => distance(corner, point) < 1e-6);
  return index < 0 ? { kind: "zone", zone, ...found.spot } : { kind: "zoneCorner", zone, index, point }; // prettier-ignore
}

interface FindOptions {
  readonly reach: number;
  readonly selected: ReadonlySet<string>;
  /** Only the handles of the circles, and not their whole line: a click there is for what is under it. */
  readonly onlyHandles: boolean;
}

/**
 * What is under the pointer, of any kind. A light comes first, as it is small, then what is selected, and the
 * outlines of zones last: they often run along a wall.
 */
export function findAny(
  scene: Pick<Scene, "walls" | "openings" | "lights" | "zones" | "grid" | "image">,
  place: Place,
  { reach, selected, onlyHandles }: FindOptions,
): FoundAny | null {
  let light: { light: Light; away: number } | null = null;
  for (const other of scene.lights) {
    const away = distance(other.position, place);
    if (away <= reach && (!light || away < light.away)) light = { light: other, away };
  }
  if (light) return { kind: "light", light: light.light, point: light.light.position };

  const chosen = scene.lights.filter(({ id }) => selected.has(id));
  const circles = chosen.flatMap((light) =>
    // The outer one first: where they are equal, it can go both ways.
    (["dim", "bright"] as const).map((circle) => ({ light, circle })),
  );
  for (const { light, circle } of circles) {
    const point = circleHandle(light, circle, scene);
    if (distance(point, place) <= reach) return { kind: "circle", light, circle, point };
  }
  const zones = scene.zones.filter(({ id }) => selected.has(id));
  const found = findZone(zones, place, reach) ?? findElementAt(scene, place, reach, selected);
  if (found) return found;
  if (!onlyHandles) {
    for (const { light, circle } of circles) {
      const radius = radiusOf(light, circle) * scene.grid.size;
      const away = distance(light.position, place);
      if (radius === 0 || Math.abs(away - radius) > reach) continue;
      const [x, y] = light.position;
      const part = radius / away;
      const point: Point = [x + (place[0] - x) * part, y + (place[1] - y) * part];
      return { kind: "circle", light, circle, point };
    }
  }
  return findZone(scene.zones, place, reach);
}
