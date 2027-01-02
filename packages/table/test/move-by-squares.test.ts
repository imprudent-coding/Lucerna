import type { Point } from "@lucerna/engine";
import { expect, test } from "vitest";
import { moveBySquares } from "../src/index.ts";

const MAP = {
  image: { fileId: "map", width: 1000, height: 500 },
  grid: { size: 100, offsetX: 0, offsetY: 0 },
};
const token = (id: string, position: Point, size = 1) => ({ id, position, size });

test("several tokens move together, and stop together at the border", () => {
  const group = [token("a", [150, 50]), token("b", [850, 150]), token("c", [500, 300], 2)];
  expect(moveBySquares(group, [1, 0], MAP)).toEqual([
    { id: "a", position: [250, 50] },
    { id: "b", position: [950, 150] },
    { id: "c", position: [600, 300] },
  ]);
  // "a" is in the first row. None goes up, in whatever order they are.
  expect(moveBySquares(group, [0, -1], MAP)).toEqual([]);
  expect(moveBySquares(group.toReversed(), [0, -1], MAP)).toEqual([]);
  expect(moveBySquares(group, [2, 0], MAP)).toEqual([]);
  expect(moveBySquares([], [1, 0], MAP)).toEqual([]);
});

test("a single token goes on the grid, and stays at the border", () => {
  expect(moveBySquares([token("a", [130, 70])], [1, 0], MAP)).toEqual([
    { id: "a", position: [250, 50] },
  ]);
  expect(moveBySquares([token("a", [950, 50])], [1, 0], MAP)).toEqual([]);
});
