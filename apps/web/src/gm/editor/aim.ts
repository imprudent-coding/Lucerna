import { distance, segment, segmentIntersection } from "@lucerna/engine";
import type { ImageSize, Point, Scene } from "@lucerna/schema";
import { clampToImage, hasProvisionalGrid, snapPoint, type Snapped } from "@lucerna/table";

/** How far a point is attracted, in pixels of the page. */
const REACH = { usual: 12, touch: 20 };
/** In squares: on a map seen from far away, a larger part would leave no free place between two points. */
const MAX_REACH = 0.3;
/** The grid attracts less: an outline that does not follow it, as of a cave, has room between its points. */
const MAX_GRID_REACH = 0.2;
const MIN_REACH = 4;
/** Farther than any map, so that nothing snaps to it. */
const NO_GRID = { size: 1e12, offsetX: -1e11, offsetY: -1e11 };
/** Closer than this, in pixels of the image, a point is on the line. */
const ON_LINE = 1e-3;

export interface AimOptions {
  /** Pixels of the page for each pixel of the image. */
  readonly scale: number;
  readonly isSnapping: boolean;
  readonly isTouch?: boolean;
  /** Keeps the line from there on a multiple of 45 degrees. */
  readonly straightFrom?: Point | undefined;
  readonly movingCorner?: Point | undefined;
  readonly movingWalls?: ReadonlySet<string> | undefined;
}

/** Where a point goes, with what attracts it. Always inside the image. */
export function aim(
  scene: Pick<Scene, "image" | "walls" | "grid">,
  from: readonly [number, number],
  { scale, isSnapping, isTouch, straightFrom, movingCorner, movingWalls }: AimOptions,
): Snapped {
  const raw: Point = [...from];
  const hasGrid = !hasProvisionalGrid(scene);
  const reachOf = (squares: number) =>
    Math.min(
      isTouch ? REACH.touch : REACH.usual,
      hasGrid ? Math.max(MIN_REACH, squares * scene.grid.size * scale) : Infinity,
    );
  const reach = reachOf(MAX_REACH);
  const snapped = { ...scene, grid: hasGrid ? scene.grid : NO_GRID };
  const snap = (point: Point): Snapped => {
    const options = { zoom: scale, movingCorner, movingWalls };
    const near = snapPoint(snapped, point, { ...options, distance: reach });
    if (near.to !== "grid" && near.to !== "half") return near;
    return snapPoint(snapped, point, { ...options, distance: reachOf(MAX_GRID_REACH) });
  };
  if (!straightFrom) {
    return isSnapping ? snap(raw) : { point: clampToImage(raw, scene.image), to: null };
  }

  const direction = directionTo(straightFrom, raw);
  const [fx, fy] = straightFrom;
  const along = ([x, y]: Point) => (x - fx) * direction[0] + (y - fy) * direction[1];
  const at = (length: number): Point => [fx + direction[0] * length, fy + direction[1] * length];
  const longest = lengthInside(straightFrom, direction, scene.image);
  const wanted = Math.min(longest, along(raw));
  const point = clampToImage(at(wanted), scene.image);
  if (!isSnapping) return { point, to: null };
  const near = snap(point);
  if (near.to && distance(near.point, at(along(near.point))) <= ON_LINE) return near;

  // What it meets on its way: a wall, or a line of the grid.
  const end = at(Math.min(longest, wanted + reach / scale));
  const isNear = (other: Point) => distance(other, point) * scale <= reach;
  const nearest = (points: Point[]) =>
    points.filter(isNear).sort((a, b) => distance(a, point) - distance(b, point))[0];
  const walls = scene.walls.filter(({ id }) => !movingWalls?.has(id));
  const crossed = walls.flatMap(({ points }) =>
    points.slice(1).flatMap((b, index) => {
      const a = points[index];
      const isMoving = [a, b].some(
        (p) => p && movingCorner && distance(p, movingCorner) <= ON_LINE,
      );
      const shared =
        a && !isMoving && segmentIntersection(segment(straightFrom, end), segment(a, b));
      return shared && shared.kind === "point" ? [[...shared.point] as Point] : [];
    }),
  );
  const onWall = nearest(crossed);
  if (onWall) return { point: onWall, to: "wall" };
  for (const [to, step] of [
    ["grid", 1],
    ["half", 0.5],
  ] as const) {
    // prettier-ignore
    const side = snapped.grid.size * step;
    const line = (value: number, offset: number) => offset + Math.round((value - offset) / side) * side; // prettier-ignore
    const lines: Point[] = [];
    if (direction[0] !== 0) lines.push(at((line(point[0], snapped.grid.offsetX) - fx) / direction[0])); // prettier-ignore
    if (direction[1] !== 0) lines.push(at((line(point[1], snapped.grid.offsetY) - fy) / direction[1])); // prettier-ignore
    const onLine = nearest(lines.filter((other) => along(other) <= longest));
    if (onLine) return { point: clampToImage(onLine, scene.image), to };
  }
  return { point, to: null };
}

const DIAGONAL = Math.SQRT1_2;
const DIRECTIONS: readonly Point[] = [
  [1, 0], [DIAGONAL, DIAGONAL], [0, 1], [-DIAGONAL, DIAGONAL],
  [-1, 0], [-DIAGONAL, -DIAGONAL], [0, -1], [DIAGONAL, -DIAGONAL],
]; // prettier-ignore

/** The nearest of eight, written exactly so that straight walls have equal coordinates. */
function directionTo([fx, fy]: Point, [x, y]: Point): Point {
  const turn = Math.round(Math.atan2(y - fy, x - fx) / (Math.PI / 4));
  return DIRECTIONS[(turn + 8) % 8] ?? [1, 0];
}

function lengthInside([x, y]: Point, [dx, dy]: Point, { width, height }: ImageSize): number {
  const until = (from: number, by: number, side: number) =>
    by === 0 ? Infinity : ((by > 0 ? side : 0) - from) / by;
  return Math.max(0, Math.min(until(x, dx, width), until(y, dy, height)));
}
