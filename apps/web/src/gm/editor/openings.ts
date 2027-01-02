import type { Opening, Point, Scene } from "@lucerna/schema";
import { hasProvisionalGrid, insertOpening, type Inserted, type NewOpening } from "@lucerna/table";
import { findSpot } from "./find.ts";

export const OPENING_TYPES = ["door", "secret_door", "window"] as const;
export type OpeningType = Opening["type"];

/** How far along a wall a line of the grid attracts, in pixels of the page and in squares. */
const SNAP = { page: 12, squares: 0.2 };
/** Two coordinates are the same. */
const SAME = 1e-6;

/** Doors are made closed. */
export const newOpening = (id: string, type: OpeningType): NewOpening =>
  type === "window" ? { id, type } : { id, type, state: "closed" };

interface SnapAlong {
  readonly scale: number;
  readonly isSnapping: boolean;
  /** What goes on the line of the grid: this far before the point. */
  readonly before?: number;
}

/**
 * The place along a line nearest to a point, on a line or a half line of the grid if one is near. Only on
 * horizontal and vertical walls: on the others the grid is met at no useful distance.
 */
export function snapAlong(
  scene: Pick<Scene, "grid" | "image">,
  [a, b]: readonly [Point, Point],
  [x, y]: Point,
  { scale, isSnapping, before = 0 }: SnapAlong,
): Point {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const part = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
  const point: Point = [a[0] + dx * part, a[1] + dy * part];
  const axis = Math.abs(dy) < SAME ? 0 : Math.abs(dx) < SAME ? 1 : null;
  if (!isSnapping || axis === null || hasProvisionalGrid(scene)) return point;
  const { size, offsetX, offsetY } = scene.grid;
  const offset = (axis === 0 ? offsetX : offsetY) + before;
  const line = offset + Math.round((point[axis] - offset) / (size / 2)) * (size / 2);
  const reach = Math.min(SNAP.page / scale, SNAP.squares * size);
  if (Math.abs(line - point[axis]) <= reach) point[axis] = line;
  return point;
}

interface Put extends SnapAlong {
  readonly opening: NewOpening;
  readonly width: number;
  /** How far the wall can be, in pixels of the image. */
  readonly reach: number;
}

/** Puts an opening on the wall nearest to a point: where the preview shows it. */
export function putOpening(
  scene: Scene,
  point: Point,
  { opening, width, reach, scale, isSnapping }: Put,
): Inserted<Scene> {
  const spot = findSpot(scene, point, reach);
  const wall = scene.walls.find(({ id }) => id === spot?.wallId);
  const [a, b] = [wall?.points[spot?.index ?? 0], wall?.points[(spot?.index ?? 0) + 1]];
  if (!spot || !wall || !a || !b) return { ok: false, reason: "no_wall" };
  // Only that wall: where two cross, the snapped point is on both.
  const one = { ...scene, walls: [{ ...wall, points: [a, b] }] };
  const put = (center: Point): Inserted<Scene> => {
    const result = insertOpening(one, center, { opening, width, reach });
    return result.ok ? { ok: true, scene: { ...scene, openings: result.scene.openings } } : result;
  };
  const snapped = put(snapAlong(scene, [a, b], spot.point, { scale, isSnapping, before: width / 2 })); // prettier-ignore
  return snapped.ok ? snapped : put(spot.point);
}

/** The scene with some openings changed, or the same one. */
export function changeOpenings(
  scene: Scene,
  ids: ReadonlySet<string>,
  change: (opening: Opening) => Opening,
): Scene {
  const openings = scene.openings.map((opening) => (ids.has(opening.id) ? change(opening) : opening)); // prettier-ignore
  return openings.every((opening, index) => opening === scene.openings[index])
    ? scene
    : { ...scene, openings };
}

/** A door that was another kind of opening is closed. */
export const withType =
  (type: OpeningType) =>
  (opening: Opening): Opening => {
    if (opening.type === type) return opening;
    const { id, from, to, note, confidence } = opening;
    const rest = {
      from,
      to,
      ...(note !== undefined && { note }),
      ...(confidence !== undefined && { confidence }),
    };
    return { ...newOpening(id, type), ...rest };
  };

/** Secret doors and windows stay as they are. */
export const withState =
  (state: "open" | "closed") =>
  (opening: Opening): Opening =>
    opening.type === "door" && opening.state !== state ? { ...opening, state } : opening;

/** Opens the doors if one is closed, or else closes them. */
export function toggleDoors(scene: Scene, ids: ReadonlySet<string>): Scene {
  const isOneClosed = scene.openings.some(
    (opening) => ids.has(opening.id) && opening.type === "door" && opening.state === "closed",
  );
  return changeOpenings(scene, ids, withState(isOneClosed ? "open" : "closed"));
}

export const centerOf = ({ from, to }: Opening): Point => [
  (from[0] + to[0]) / 2,
  (from[1] + to[1]) / 2,
];
