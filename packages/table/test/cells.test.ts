import type { Point } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  cellsOf,
  convertMask,
  emptyMask,
  fillPolygon,
  fillRectangle,
  fillStroke,
  hasCellAt,
  type Cells,
} from "../src/cells.ts";
import { makeRandom } from "./random-commands.ts";

const CELLS: Cells = { cellSize: 10, columns: 43, rows: 31 };

/** The centers of the cells in a mask, or those for which something is true. */
function list(cells: Cells, isIn: (center: Point) => boolean): string[] {
  const found: string[] = [];
  for (let row = 0; row < cells.rows; row++) {
    for (let column = 0; column < cells.columns; column++) {
      const center: Point = [(column + 0.5) * cells.cellSize, (row + 0.5) * cells.cellSize];
      if (isIn(center)) found.push(center.join());
    }
  }
  return found;
}
const inMask = (mask: Uint8Array, cells = CELLS) => list(cells, (center) => hasCellAt(mask, cells, center)); // prettier-ignore

test("the cells stay within their limits on an image of any shape", () => {
  const sizes = [1, 2, 7, 255, 256, 257, 511, 513, 1_000, 6_000, 8_000, 12_345, 16_384, 65_536];
  for (const width of sizes) {
    for (const height of sizes) {
      const { cellSize, columns, rows } = cellsOf({ width, height });
      expect(columns * rows).toBeLessThanOrEqual(65_536);
      expect(Math.max(columns, rows)).toBeLessThanOrEqual(512);
      // They cover the image, and the last one is on it.
      expect(columns * cellSize).toBeGreaterThanOrEqual(width);
      expect((columns - 1) * cellSize).toBeLessThan(width);
      expect(rows * cellSize).toBeGreaterThanOrEqual(height);
      expect((rows - 1) * cellSize).toBeLessThan(height);
    }
  }
  expect(cellsOf({ width: 8_000, height: 6_000 })).toEqual({
    ...{ cellSize: 28, columns: 286, rows: 215 },
  });
});

test("a stroke takes the cells whose center is within its radius", () => {
  const random = makeRandom(1);
  const distance = ([x, y]: Point, [[ax, ay], [bx, by]]: [Point, Point]) => {
    const squared = (bx - ax) ** 2 + (by - ay) ** 2;
    const along = squared === 0 ? 0 : ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / squared;
    const t = Math.min(1, Math.max(0, along));
    return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
  };
  for (let round = 0; round < 300; round++) {
    const points = Array.from({ length: 1 + Math.floor(random.next() * 6) }, (): Point => {
      const point: Point = [random.next() * 700 - 150, random.next() * 600 - 150];
      // Also straight and repeated ones.
      return random.chance(0.3) ? [Math.round(point[0] / 100) * 100, 120] : point;
    });
    const radius = random.pick([8, 15, 40, 300], 8) + random.next();
    const mask = emptyMask(CELLS);
    fillStroke(mask, CELLS, points, radius);
    const lines = points.map((point, index): [Point, Point] => [points[index - 1] ?? point, point]);
    const expected = list(CELLS, (center) => lines.some((line) => distance(center, line) < radius));
    expect(inMask(mask), JSON.stringify({ points, radius })).toEqual(expected);
  }
});

test("the smallest brush and rectangle take the cell that they touch, and none beyond the map", () => {
  const mask = emptyMask(CELLS);
  fillStroke(mask, CELLS, [[101, 109]], 0.01);
  expect(inMask(mask)).toContain("105,105");
  const thin = emptyMask(CELLS);
  fillRectangle(thin, CELLS, { x: 101, y: 51, width: 1, height: 30 });
  expect(inMask(thin)).toEqual(["105,55", "105,65", "105,75"]);
  const away = emptyMask(CELLS);
  fillRectangle(away, CELLS, { x: 9_000, y: 51, width: 1, height: 30 });
  fillStroke(away, CELLS, [[-500, -500]], 40);
  expect(inMask(away)).toEqual([]);
});

test("a rectangle and a polygon take the cells whose center is in them", () => {
  const rectangle = emptyMask(CELLS);
  fillRectangle(rectangle, CELLS, { x: -20, y: 44, width: 77, height: 9_000 });
  const isIn = ([x, y]: Point) => x < 57 && y > 44;
  expect(inMask(rectangle)).toEqual(list(CELLS, isIn));

  const triangle = emptyMask(CELLS);
  fillPolygon(triangle, CELLS, [[-50, 3], [420, 3], [-50, 473]]); // prettier-ignore
  const isBelow = ([x, y]: Point) => y > 3 && x + y < 423;
  expect(inMask(triangle)).toEqual(list(CELLS, isBelow));

  // The hole of a star stays out.
  const crossed = emptyMask(CELLS);
  fillPolygon(crossed, CELLS, [[0, 0], [200, 0], [200, 200], [50, 200], [50, 50], [150, 50], [150, 300], [0, 300]]); // prettier-ignore
  expect(hasCellAt(crossed, CELLS, [100, 100])).toBe(false);
  expect(hasCellAt(crossed, CELLS, [25, 100])).toBe(true);
});

test("on another size a cover never loses a place, and the rest only what its center tells", () => {
  const random = makeRandom(2);
  const from = { cells: cellsOf({ width: 3_000, height: 2_000 }), image: { width: 3_000, height: 2_000 } }; // prettier-ignore
  const old = emptyMask(from.cells);
  for (let i = 0; i < 20; i++) {
    fillStroke(old, from.cells, [[random.next() * 3_000, random.next() * 2_000]], 60);
  }
  for (const scale of [0.1, 0.37, 1, 1.9, 4]) {
    const image = { width: Math.round(3_000 * scale), height: Math.round(2_000 * scale) };
    const to = { cells: cellsOf(image), image };
    const covered = convertMask(old, from, to, true);
    const seen = convertMask(old, from, to, false);
    for (let i = 0; i < 20_000; i++) {
      const [x, y] = [random.next(), random.next()];
      const was = hasCellAt(old, from.cells, [x * 3_000, y * 2_000]);
      const place: Point = [x * image.width, y * image.height];
      if (was) expect(hasCellAt(covered, to.cells, place)).toBe(true);
      if (hasCellAt(seen, to.cells, place)) expect(hasCellAt(covered, to.cells, place)).toBe(true);
    }
  }
});
