import { expect, test } from "vitest";
import { clampToken, snapToken, squareAt } from "../src/rendering/squares.ts";

const map = { width: 1000, height: 700 };
const grid = { size: 100, offsetX: 0, offsetY: 0 };

test("finds the square of a point", () => {
  expect(squareAt([250, 199], map, grid)).toEqual({ column: 2, row: 1 });
});

test("the borders of the map belong to the last column and row", () => {
  expect(squareAt([1000, 700], map, grid)).toEqual({ column: 9, row: 6 });
  expect(squareAt([0, 0], map, grid)).toEqual({ column: 0, row: 0 });
});

test("a strip thinner than half a square is not a column", () => {
  const shifted = { size: 100, offsetX: 30, offsetY: 230 };
  // Columns start at 30, and the last whole one ends at 930. Rows start at 30, as 230 is a corner.
  expect(squareAt([10, 10], map, shifted)).toEqual({ column: 0, row: 0 });
  expect(squareAt([31, 131], map, shifted)).toEqual({ column: 0, row: 1 });
  expect(squareAt([1000, 700], map, shifted)).toEqual({ column: 9, row: 6 });
  expect(squareAt([990, 0], map, { ...grid, offsetX: -40 }).column).toBe(9);
  expect(squareAt([990, 0], map, { ...grid, offsetX: 40 }).column).toBe(9);
});

test.each([
  [1, [250, 350]],
  [3, [250, 350]],
  [2, [200, 300]],
  [4, [200, 300]],
  [0.5, [225, 325]],
  [0.25, [225, 325]],
])("a token of %d squares snaps to %j", (size, expected) => {
  expect(snapToken([229, 322], size, map, grid)).toEqual(expected);
});

test("snaps to a grid with an offset", () => {
  const shifted = { size: 70, offsetX: 12.5, offsetY: -5 };
  expect(snapToken([100, 100], 1, map, shifted)).toEqual([117.5, 100]);
});

test("a token beyond the borders snaps to the last place inside", () => {
  expect(snapToken([5000, -300], 1, map, grid)).toEqual([950, 50]);
  expect(snapToken([5000, -300], 4, map, grid)).toEqual([800, 200]);
  expect(snapToken([5000, -300], 0.5, map, grid)).toEqual([975, 25]);
});

test("a grid slightly too large keeps its last column", () => {
  // 10 squares of 100.1 are one pixel wider than the map.
  const [x] = snapToken([1000, 50], 1, map, { ...grid, size: 100.1 });
  expect(x).toBeCloseTo(950.95);
});

test("a token larger than the map stays in its middle", () => {
  expect(clampToken([0, 0], 20, map, grid)).toEqual([500, 350]);
  expect(snapToken([0, 0], 20, map, grid)).toEqual([500, 350]);
});

test("without the grid a token stays whole inside the map", () => {
  expect(clampToken([-10, 333.3], 1, map, grid)).toEqual([50, 333.3]);
  expect(clampToken([999, 690], 2, map, grid)).toEqual([900, 600]);
});
