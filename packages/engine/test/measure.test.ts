import { expect, test } from "vitest";
import { countLegs, type DiagonalRule, type Point } from "../src/index.ts";

const SIZE = 70;
/** In squares, from the middle of the first one. */
const path = (...points: Point[]): Point[] =>
  points.map(([x, y]) => [(x + 0.5) * SIZE, (y + 0.5) * SIZE]);
const count = (rule: DiagonalRule, ...points: Point[]) => countLegs(path(...points), SIZE, rule);

test.each<[string, Point, number, number]>([
  ["nowhere", [0, 0], 0, 0],
  ["straight", [7, 0], 7, 7],
  ["one diagonal", [1, 1], 1, 1],
  ["two diagonals", [2, 2], 2, 3],
  ["three diagonals", [-3, 3], 3, 4],
  ["four diagonals", [-4, -4], 4, 6],
  ["partly diagonal", [5, -2], 5, 6],
  ["a long way", [120, 95], 120, 167],
])("one leg: %s", (_, end, same, alternating) => {
  expect(count("same", [0, 0], end)).toEqual([same]);
  expect(count("alternating", [0, 0], end)).toEqual([alternating]);
});

test("several legs, with the alternation going on from one to the next", () => {
  const points: Point[] = [[0, 0], [1, 1], [4, 1], [5, 2], [6, 3], [6, 3]]; // prettier-ignore
  expect(count("same", ...points)).toEqual([1, 3, 1, 1, 0]);
  expect(count("alternating", ...points)).toEqual([1, 3, 2, 1, 0]);
});

test("a path divided in legs is as long as in one", () => {
  const steps = Array.from({ length: 12 }, (_, index): Point => [index, index]);
  const total = count("alternating", ...steps).reduce((sum, leg) => sum + leg, 0);
  expect(count("alternating", [0, 0], [11, 11])).toEqual([total]);
});

test("from the middle of a token as wide as two squares, those that it covers do not count", () => {
  const ogre: Point = [0.5, 0.5];
  for (const own of [[0, 0], [1, 0], [0, 1], [1, 1]] as Point[]) expect(count("same", ogre, own)).toEqual([0]); // prettier-ignore
  expect(count("same", ogre, [2, 1])).toEqual([1]);
  expect(count("same", ogre, [-1, 0])).toEqual([1]);
  expect(count("same", ogre, [5, -2])).toEqual([4]);
});

test.each([1, 1.5, 2, 3, 4, 5])("around a token %f squares wide, the next square counts 1", (width) => {
  // As it is snapped: an even one is on a corner.
  const middle = Math.round(width) % 2 === 0 ? 0.5 : 0;
  const reach = Math.floor(Math.round(width) / 2);
  const last = middle + reach - (middle > 0 ? 0.5 : 0);
  const token: Point = [middle, middle];
  for (const rule of ["same", "alternating"] as const) {
    for (const [away, x] of [[0, last], [1, last + 1], [5, last + 5]] as const) {
      const ends = [[x, 0], [0, x], [2 * middle - x, 0]] as Point[]; // prettier-ignore
      for (const end of ends) {
        expect(countLegs(path(token, end), SIZE, rule, { first: width })).toEqual([away]);
        expect(countLegs(path(end, token), SIZE, rule, { last: width })).toEqual([away]);
      }
    }
  }
  const corner: Point = [last + 2, last + 2];
  expect(countLegs(path(token, corner), SIZE, "alternating", { first: width })).toEqual([3]);
}); // prettier-ignore

test("between two large tokens, and only at the ends of a path", () => {
  const widths = { first: 3, last: 2 };
  expect(countLegs(path([0, 0], [2.5, 0.5]), SIZE, "same", widths)).toEqual([1]);
  expect(countLegs(path([0, 0], [6.5, 0.5]), SIZE, "same", widths)).toEqual([5]);
  expect(countLegs(path([0, 0], [1, 0]), SIZE, "same", widths)).toEqual([0]);
  expect(countLegs(path([0, 0], [4, 0], [4, 5.5]), SIZE, "same", widths)).toEqual([3, 5]);
});

test("a grid that is not of whole pixels does not change the count", () => {
  const size = 69.3217;
  const at = (x: number, y: number): Point => [13.37 + (x + 0.5) * size, 4.2 + (y + 0.5) * size];
  for (let squares = 0; squares < 200; squares++) {
    expect(countLegs([at(0, 0), at(squares, 3)], size, "same")).toEqual([Math.max(squares, 3)]);
  }
});

test("no leg without two points", () => {
  expect(countLegs([], SIZE, "same")).toEqual([]);
  expect(count("same", [3, 3])).toEqual([]);
});
