import { distance, EPSILON } from "@lucerna/engine";
import type { Grid, Point, Scene } from "@lucerna/schema";
import {
  clampToImage,
  closestPoint,
  isSame,
  stretchesOf,
  type Geometry,
  type Stretch,
} from "./geometry.ts";

export interface Snapped {
  point: Point;
  /** What the point is on now. `grid` is a corner of the squares, `half` a place halfway between two. */
  to: "corner" | "wall" | "grid" | "half" | null;
}

export interface SnapOptions {
  /** How far a point can move, in pixels of the screen. */
  distance: number;
  /** Pixels of the screen for each pixel of the image. */
  zoom: number;
  /** A corner that is being moved: it and the pieces of wall that end there do not count. */
  movingCorner?: Point | undefined;
  /** Walls that are being moved. */
  movingWalls?: ReadonlySet<string> | undefined;
}

/**
 * Moves a point to what it is near, and always inside the image. Corners come before walls, then the
 * corners of the grid, then half squares, even if something of a later kind is nearer. On a wall it goes
 * to where a line of the grid, or of the half squares, crosses it, if that is near too.
 */
export function snapPoint(
  scene: Pick<Geometry, "image" | "walls"> & Pick<Scene, "grid">,
  point: Point,
  options: SnapOptions,
): Snapped {
  const { image, grid } = scene;
  const reach = options.distance / options.zoom;
  const inside = clampToImage(point, image);
  const nearest = (points: Point[]) => {
    let best: Point | undefined;
    for (const other of points) {
      const away = distance(other, inside);
      if (away <= (best ? distance(best, inside) - EPSILON : reach)) best = other;
    }
    return best && ([...best] as Point);
  };

  const { movingCorner, movingWalls } = options;
  const isMoving = (corner: Point) => movingCorner !== undefined && isSame(corner, movingCorner);
  const walls = scene.walls.filter(({ id }) => !movingWalls?.has(id));
  const corner = nearest(walls.flatMap(({ points }) => points).filter((end) => !isMoving(end)));
  if (corner) return { point: corner, to: "corner" };

  let wall: { stretch: Stretch; point: Point } | undefined;
  for (const stretch of walls.flatMap(({ points }) => stretchesOf(points))) {
    if (isMoving(stretch.a) || isMoving(stretch.b)) continue;
    const near = nearest([closestPoint(stretch, inside)]);
    if (!near) continue;
    if (!wall || distance(near, inside) < distance(wall.point, inside) - EPSILON) {
      wall = { stretch, point: near };
    }
  }
  if (wall) {
    const { stretch, point } = wall;
    const onLine =
      nearest(crossings(stretch, point, grid, 1)) ?? nearest(crossings(stretch, point, grid, 0.5));
    return { point: onLine ?? point, to: "wall" };
  }

  for (const [to, step] of [
    ["grid", 1],
    ["half", 0.5],
  ] as const) {
    // prettier-ignore
    const near = nearest([nearestLines(inside, grid, step)]);
    // A line beyond the edge of the image is not on the map.
    if (near && isSame(near, clampToImage(near, image))) {
      return { point: clampToImage(near, image), to };
    }
  }
  return { point: inside, to: null };
}

/** The closest vertical and horizontal line of a grid, with squares of `step` times its size. */
function nearestLines([x, y]: Point, { size, offsetX, offsetY }: Grid, step: number): Point {
  const side = size * step;
  return [
    offsetX + Math.round((x - offsetX) / side) * side,
    offsetY + Math.round((y - offsetY) / side) * side,
  ];
}

/** Where the closest lines of the grid cross a piece of wall. */
function crossings({ a, b }: Stretch, point: Point, grid: Grid, step: number): Point[] {
  const [x, y] = nearestLines(point, grid, step);
  const found: Point[] = [];
  const atX = (x - a[0]) / (b[0] - a[0]);
  const atY = (y - a[1]) / (b[1] - a[1]);
  if (atX >= 0 && atX <= 1) found.push([x, a[1] + atX * (b[1] - a[1])]);
  if (atY >= 0 && atY <= 1) found.push([a[0] + atY * (b[0] - a[0]), y]);
  return found;
}
