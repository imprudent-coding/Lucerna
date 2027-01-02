import type { Point as EnginePoint } from "@lucerna/engine";
import {
  decodeMask,
  encodeMask,
  type Area,
  type Exploration,
  type ImageSize,
  type Point,
} from "@lucerna/schema";

// The masks of `Exploration` as bytes: one bit for each cell, row by row, the highest bit first. A cell
// belongs to a shape if its center does.

/** At most 8 KiB for each mask: about 300 cells on the longer side of a map. See docs/decisions/0030. */
const MAX_CELLS = 65_536;
/** On one side, which bounds the work on a map that is long and thin. */
const MAX_LINES = 512;

export type Cells = Pick<Exploration, "cellSize" | "columns" | "rows">;

export const sameCells = (a: Cells, b: Cells) =>
  a.cellSize === b.cellSize && a.columns === b.columns && a.rows === b.rows;

/** The smallest whole cells that stay within the limits. */
export function cellsOf({ width, height }: ImageSize): Cells {
  const smallest = Math.max(Math.max(width, height) / MAX_LINES, Math.sqrt((width * height) / MAX_CELLS)); // prettier-ignore
  for (let cellSize = Math.ceil(smallest); ; cellSize++) {
    const columns = Math.ceil(width / cellSize);
    const rows = Math.ceil(height / cellSize);
    if (columns * rows <= MAX_CELLS) return { cellSize, columns, rows };
  }
}

export const emptyMask = ({ columns, rows }: Cells) => new Uint8Array(Math.ceil((columns * rows) / 8)); // prettier-ignore

export const newExploration = (sceneId: string, image: ImageSize): Exploration => {
  const cells = cellsOf(image);
  return { sceneId, ...cells, seen: encodeMask(emptyMask(cells)) };
};

/** Absent if it is empty. */
export const readMask = (mask: string | undefined): Uint8Array | undefined =>
  mask === undefined ? undefined : decodeMask(mask);

/** Nothing for an empty one. */
export const writeMask = (mask: Uint8Array): string | undefined =>
  mask.some((byte) => byte > 0) ? encodeMask(mask) : undefined;

export function addMask(mask: Uint8Array, other: Uint8Array): void {
  for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] ?? 0) | (other[i] ?? 0);
}

export function removeMask(mask: Uint8Array, other: Uint8Array): void {
  for (let i = 0; i < mask.length; i++) mask[i] = (mask[i] ?? 0) & ~(other[i] ?? 0);
}

function hasBit(mask: Uint8Array, index: number): boolean {
  return ((mask[index >> 3] ?? 0) & (0x80 >> (index & 7))) !== 0;
}

export function hasCellAt(mask: Uint8Array, cells: Cells, [x, y]: Point): boolean {
  const column = Math.floor(x / cells.cellSize);
  const row = Math.floor(y / cells.cellSize);
  if (column < 0 || row < 0 || column >= cells.columns || row >= cells.rows) return false;
  return hasBit(mask, row * cells.columns + column);
}

/** From one bit to another, excluded. */
function fillBits(mask: Uint8Array, from: number, to: number): void {
  if (from >= to) return;
  const first = from >> 3;
  const last = (to - 1) >> 3;
  const head = 0xff >> (from & 7);
  const tail = 0xff << (7 - ((to - 1) & 7));
  if (first === last) {
    mask[first] = (mask[first] ?? 0) | (head & tail);
    return;
  }
  mask[first] = (mask[first] ?? 0) | head;
  mask.fill(0xff, first + 1, last);
  mask[last] = (mask[last] ?? 0) | tail;
}

/** The first line whose center is not before this place. */
const lineFrom = (place: number, cellSize: number, count: number) =>
  Math.min(count, Math.max(0, Math.ceil(place / cellSize - 0.5)));

/** The cells of a row whose center is between two places. */
function fillRow(
  mask: Uint8Array,
  { cellSize, columns }: Cells,
  row: number,
  from: number,
  to: number,
) {
  const start = row * columns;
  fillBits(
    mask,
    start + lineFrom(from, cellSize, columns),
    start + lineFrom(to, cellSize, columns),
  );
}

/** Kept between calls, all zero. */
let flips = new Uint8Array(0);

/** Where a polygon crosses itself the even-odd rule applies, as in the engine. */
export function fillPolygon(mask: Uint8Array, cells: Cells, polygon: readonly EnginePoint[]): void {
  const { cellSize, columns, rows } = cells;
  // Each side flips all that is on its right, so that there is nothing to sort: a light among many walls has
  // thousands of sides, each across hundreds of rows.
  const width = columns + 1;
  if (flips.length < width * rows) flips = new Uint8Array(width * rows);
  let top = rows;
  let bottom = 0;
  let previous = polygon.at(-1);
  for (const current of polygon) {
    if (!previous) break;
    const [[ax, ay], [bx, by]] = previous[1] < current[1] ? [previous, current] : [current, previous]; // prettier-ignore
    const start = lineFrom(ay, cellSize, rows);
    const end = lineFrom(by, cellSize, rows);
    for (let row = start; row < end; row++) {
      const y = (row + 0.5) * cellSize;
      const x = ax + ((y - ay) / (by - ay)) * (bx - ax);
      const at = row * width + lineFrom(x, cellSize, columns);
      flips[at] = (flips[at] ?? 0) ^ 1;
    }
    if (start < end) {
      top = Math.min(top, start);
      bottom = Math.max(bottom, end);
    }
    previous = current;
  }
  for (let row = top; row < bottom; row++) {
    let from = -1;
    for (let column = 0; column < width; column++) {
      if (flips[row * width + column] !== 1) continue;
      flips[row * width + column] = 0;
      if (from >= 0) fillBits(mask, row * columns + from, row * columns + column);
      from = from < 0 ? column : -1;
    }
  }
}

/** At least one cell on each side, so that no rectangle on the map is lost. */
export function fillRectangle(mask: Uint8Array, cells: Cells, { x, y, width, height }: Area): void {
  const { cellSize, columns, rows } = cells;
  const range = (from: number, size: number, count: number) => {
    const start = lineFrom(from, cellSize, count);
    const end = lineFrom(from + size, cellSize, count);
    if (start < end || from + size <= 0 || from >= count * cellSize) return [start, end] as const;
    const middle = Math.min(count - 1, Math.max(0, Math.floor((from + size / 2) / cellSize)));
    return [middle, middle + 1] as const;
  };
  const [left, right] = range(x, width, columns);
  const [top, bottom] = range(y, height, rows);
  for (let row = top; row < bottom; row++) {
    fillBits(mask, row * columns + left, row * columns + right);
  }
}

/**
 * All that a round brush touches along a line. Its work is at most one interval for each point and row, and
 * a row is written only where the stroke goes beyond what it just covered.
 */
export function fillStroke(
  mask: Uint8Array,
  cells: Cells,
  points: readonly Point[],
  brush: number,
): void {
  const { cellSize, columns, rows } = cells;
  // So that the smallest brush still takes the cell that it touches.
  const radius = Math.max(brush, cellSize * Math.SQRT1_2);
  const width = columns * cellSize;
  /** What was last written in each row. */
  const lefts = new Float64Array(rows).fill(Infinity);
  const rights = new Float64Array(rows).fill(-Infinity);
  for (const [index, to] of points.entries()) {
    const from = points[index - 1] ?? to;
    const cross = strokeCrossing(from, to, radius);
    const end = lineFrom(Math.max(from[1], to[1]) + radius, cellSize, rows);
    for (let row = lineFrom(Math.min(from[1], to[1]) - radius, cellSize, rows); row < end; row++) {
      const [oldLeft = Infinity, oldRight = -Infinity] = [lefts[row], rights[row]];
      if (oldLeft <= 0 && oldRight >= width) continue;
      const { left, right } = cross((row + 0.5) * cellSize);
      if (left > right || (left >= oldLeft && right <= oldRight)) continue;
      fillRow(mask, cells, row, left, right);
      lefts[row] = left;
      rights[row] = right;
    }
  }
}

/** Tells where a horizontal line enters and leaves the places within `radius` of a segment, which are convex. */
function strokeCrossing([ax, ay]: Point, [bx, by]: Point, radius: number) {
  const length = Math.hypot(bx - ax, by - ay);
  const slope = by === ay ? 0 : (bx - ax) / (by - ay);
  // From the segment to a side of the rectangle around it.
  const sideX = length === 0 ? 0 : ((ay - by) / length) * radius;
  const sideY = length === 0 ? 0 : ((bx - ax) / length) * radius;
  const [top, bottom] = [Math.min(ay, by), Math.max(ay, by)];
  const halfWidth = (distance: number) => Math.sqrt(radius * radius - distance * distance);
  return (y: number): { left: number; right: number } => {
    let left = Infinity;
    let right = -Infinity;
    if (Math.abs(y - ay) <= radius) {
      const half = halfWidth(y - ay);
      left = ax - half;
      right = ax + half;
    }
    if (Math.abs(y - by) <= radius) {
      const half = halfWidth(y - by);
      left = Math.min(left, bx - half);
      right = Math.max(right, bx + half);
    }
    if (ay === by) return { left, right };
    for (let sign = -1; sign <= 1; sign += 2) {
      const along = y - sign * sideY;
      if (along < top || along > bottom) continue;
      const x = ax + sign * sideX + (along - ay) * slope;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    return { left, right };
  };
}

/**
 * The same places in the cells of an image of another size. With `any`, a cell is in the mask if it
 * touches one that was: what was covered stays so to the last pixel. Otherwise its center decides.
 */
export function convertMask(
  mask: Uint8Array,
  from: { cells: Cells; image: ImageSize },
  to: { cells: Cells; image: ImageSize },
  any: boolean,
): Uint8Array {
  const result = emptyMask(to.cells);
  const ranges = (axis: "width" | "height", count: number, oldCount: number) => {
    const scale = (from.image[axis] / to.image[axis]) * (to.cells.cellSize / from.cells.cellSize);
    return Array.from({ length: count }, (_, line) => {
      const middle = Math.floor((line + 0.5) * scale);
      // A tolerance, because cells that only touch do not overlap.
      const first = any ? Math.floor(line * scale + 1e-6) : middle;
      const last = any ? Math.ceil((line + 1) * scale - 1e-6) - 1 : middle;
      return [first, Math.min(oldCount - 1, last)] as const;
    });
  };
  const columns = ranges("width", to.cells.columns, from.cells.columns);
  for (const [row, [top, bottom]] of ranges("height", to.cells.rows, from.cells.rows).entries()) {
    for (const [column, [left, right]] of columns.entries()) {
      let isIn = false;
      for (let y = top; y <= bottom && !isIn; y++) {
        for (let x = left; x <= right && !isIn; x++)
          isIn = hasBit(mask, y * from.cells.columns + x);
      }
      const index = row * to.cells.columns + column;
      if (isIn) fillBits(result, index, index + 1);
    }
  }
  return result;
}
