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
