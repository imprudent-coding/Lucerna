import type { Point } from "@lucerna/engine";
import type { Grid, ImageSize } from "@lucerna/schema";

/** A rectangle over squares of the drawing, which gives the grid. */
export interface Area {
  /** Top left. */
  readonly x: number;
  readonly y: number;
  /** Of a square. */
  readonly size: number;
  readonly columns: number;
  readonly rows: number;
}

/** Two opposite corners, as the pointer left them. */
export type Drawn = readonly [Point, Point];

/** From the top left, clockwise. */
export type Corner = 0 | 1 | 2 | 3;
export const CORNERS: readonly Corner[] = [0, 1, 2, 3];

/** Smaller squares can neither be seen nor hold a token. */
export const MIN_SQUARE = 8;
/** How many times longer the sides become at each extension: an error stays less than half a square. */
const EXTENSION = 4;

const modulo = (value: number, by: number): number => ((value % by) + by) % by;

/** A tiny image has one square, larger than it. */
export const largestSquare = ({ width, height }: ImageSize): number =>
  Math.max(width, height, MIN_SQUARE);

/** The same lines, with the offset in the first square. */
export function normalizeGrid({ size, offsetX, offsetY }: Grid, image: ImageSize): Grid {
  const side = Math.min(Math.max(size, MIN_SQUARE), largestSquare(image));
  return { size: side, offsetX: modulo(offsetX, side), offsetY: modulo(offsetY, side) };
}

export const gridOfArea = ({ x, y, size }: Area): Grid => ({ size, offsetX: x, offsetY: y });

/** Of the squares in a drawn rectangle, even if they are too small to be used. */
export const sizeBetween = (
  [from, to]: Drawn,
  { columns, rows }: { columns: number; rows: number },
): number => (Math.abs(to[0] - from[0]) / columns + Math.abs(to[1] - from[1]) / rows) / 2;

/** Between two opposite corners, with whole squares as near as possible to what was drawn. */
export function areaBetween(
  drawn: Drawn,
  { columns, rows }: { columns: number; rows: number },
): Area {
  const [from, to] = drawn;
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const size = Math.max(MIN_SQUARE, sizeBetween(drawn, { columns, rows }));
  return {
    x: dx < 0 ? from[0] - size * columns : from[0],
    y: dy < 0 ? from[1] - size * rows : from[1],
    size,
    columns,
    rows,
  };
}

export function cornerOf({ x, y, size, columns, rows }: Area, corner: Corner): Point {
  const isRight = corner === 1 || corner === 2;
  return [isRight ? x + size * columns : x, corner >= 2 ? y + size * rows : y];
}

const oppositeOf = (corner: Corner) => ((corner + 2) % 4) as Corner;

/** The points that give the area again, whatever the number of squares. */
export const pointsOf = (area: Area): Drawn => [cornerOf(area, 0), cornerOf(area, 2)];

/** The opposite corner stays, and the moved one cannot go beyond it. */
export function moveCorner(area: Area, corner: Corner, to: Point): Drawn {
  const fixed = cornerOf(area, oppositeOf(corner));
  const old = cornerOf(area, corner);
  const keep = (axis: 0 | 1) =>
    old[axis] > fixed[axis] ? Math.max(to[axis], fixed[axis] + 1) : Math.min(to[axis], fixed[axis] - 1); // prettier-ignore
  return [fixed, [keep(0), keep(1)]];
}

/** In the middle of a rectangle of the map, on the lines of a grid. */
export function areaInside(
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
  { size, offsetX, offsetY }: Grid,
  { columns, rows }: { columns: number; rows: number },
): Area {
  const start = (middle: number, count: number, offset: number) =>
    offset + Math.round((middle - (count * size) / 2 - offset) / size) * size;
  return {
    x: start(x + width / 2, columns, offsetX),
    y: start(y + height / 2, rows, offsetY),
    size,
    columns,
    rows,
  };
}

/**
 * The same squares and more of them, towards the farthest side of the map, where a small error of size
 * can be seen and corrected with the corner. Null if there is no room.
 */
export function extendArea(area: Area, image: ImageSize): { area: Area; corner: Corner } | null {
  const extend = (start: number, count: number, length: number) => {
    const after = Math.floor((length - start) / area.size);
    const before = Math.floor((start + count * area.size) / area.size);
    const isForward = after >= before;
    const more = Math.max(count, Math.min(count * EXTENSION, isForward ? after : before));
    return {
      isForward,
      count: more,
      start: isForward ? start : start - (more - count) * area.size,
    };
  };
  const across = extend(area.x, area.columns, image.width);
  const down = extend(area.y, area.rows, image.height);
  if (across.count === area.columns && down.count === area.rows) return null;
  const corner = down.isForward ? (across.isForward ? 2 : 3) : across.isForward ? 1 : 0;
  return {
    area: {
      x: across.start,
      y: down.start,
      size: area.size,
      columns: across.count,
      rows: down.count,
    },
    corner,
  };
}
