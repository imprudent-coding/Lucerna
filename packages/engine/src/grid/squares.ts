import type { Point } from "../geometry.ts";

interface Size {
  readonly width: number;
  readonly height: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Side of a square and position of one of its corners, in pixels of the map image. */
export interface SquareGrid {
  readonly size: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface Square {
  readonly column: number;
  readonly row: number;
}

/** In squares. Hides the rounding errors of positions that are exactly on a limit. */
const TOLERANCE = 1e-6;

/** The squares of an axis are those with their middle on the map. */
const firstOnAxis = (size: number, offset: number) => Math.ceil(-offset / size - 0.5 - TOLERANCE);

/** The top left corner of the first square, which can be a little before the map. */
export function firstCorner({ size, offsetX, offsetY }: SquareGrid): Point {
  return [offsetX + firstOnAxis(size, offsetX) * size, offsetY + firstOnAxis(size, offsetY) * size];
}

function squareOnAxis(value: number, length: number, size: number, offset: number): number {
  const first = firstOnAxis(size, offset);
  const last = Math.max(first, Math.floor((length - offset) / size - 0.5 + TOLERANCE));
  return clamp(Math.floor((value - offset) / size), first, last) - first;
}

/**
 * The square that contains a point, counting from 0 at the top left. What is left of the map beyond
 * the first and the last square belongs to them.
 */
export function squareAt([x, y]: Point, map: Size, grid: SquareGrid): Square {
  return {
    column: squareOnAxis(x, map.width, grid.size, grid.offsetX),
    row: squareOnAxis(y, map.height, grid.size, grid.offsetY),
  };
}

function clampOnAxis(value: number, length: number, side: number): number {
  const half = Math.min(side, length) / 2;
  return clamp(value, half, length - half);
}

/** The closest position that keeps a token inside the map. */
export function clampToken([x, y]: Point, size: number, map: Size, grid: SquareGrid): Point {
  const side = size * grid.size;
  return [clampOnAxis(x, map.width, side), clampOnAxis(y, map.height, side)];
}

/** Whether the center of a token of this size goes on a corner of the squares. */
const isOnCorner = (size: number) => size >= 1 && Math.round(size) % 2 === 0;

function snapOnAxis(
  value: number,
  length: number,
  size: number,
  square: number,
  offset: number,
): number {
  // Tokens smaller than a square go in the middle of its quarters. The others have their sides on
  // the lines, so their center is in the middle of a square or on a corner.
  const step = size < 1 ? square / 2 : square;
  const isCentered = !isOnCorner(size);
  const origin = offset + (isCentered ? step / 2 : 0);
  // As the squares, which can be cut by the border, a token can go over it by less than half a square.
  const border = (Math.max(size - 1, 0) / 2) * square;
  const first = Math.ceil((border - origin) / step - TOLERANCE);
  const last = Math.floor((length - border - origin) / step + TOLERANCE);
  if (first > last) return clampOnAxis(value, length, size * square);
  const nearest = Math.round((value - origin) / step - TOLERANCE);
  return clamp(origin + clamp(nearest, first, last) * step, 0, length);
}

/** The closest place on the grid for a token, always on the map. */
export function snapToken([x, y]: Point, size: number, map: Size, grid: SquareGrid): Point {
  return [
    snapOnAxis(x, map.width, size, grid.size, grid.offsetX),
    snapOnAxis(y, map.height, size, grid.size, grid.offsetY),
  ];
}

/** In squares. Chooses between two places at the same distance. */
const NUDGE = 1e-3;

/**
 * The closest place on the grid for a token whose size changes. Of two as close, it goes
 * to the right and down when it leaves the middle of a square, and to the left and up when it leaves a
 * corner. So the old size gives back the old place, whatever sizes come between.
 */
export function snapResized(
  [x, y]: Point,
  from: number,
  to: number,
  map: Size,
  grid: SquareGrid,
): Point {
  const nudge = (isOnCorner(from) ? -1 : 1) * NUDGE * grid.size;
  return snapToken([x + nudge, y + nudge], to, map, grid);
}
