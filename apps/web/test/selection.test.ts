import type { Point } from "@lucerna/engine";
import type { Creature } from "@lucerna/schema";
import { expect, test } from "vitest";
import { isOnToken, moveBySquares, rectBetween, tokenIdsInside } from "../src/gm/selection.ts";
import type { SceneToken } from "../src/map/map-model.ts";

const MAP = {
  image: { fileId: "map", width: 1000, height: 500 },
  grid: { size: 100, offsetX: 0, offsetY: 0 },
};
const token = (id: string, position: Point, size = 1): SceneToken => ({
  id,
  position,
  size,
  isHidden: false,
  creature: {} as Creature,
});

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

test("a rectangle takes the tokens with their middle inside, drawn in any direction", () => {
  const tokens = [token("a", [150, 50]), token("b", [850, 150]), token("c", [320, 300], 2)];
  expect(rectBetween([300, 400], [100, 0])).toEqual({ x: 100, y: 0, width: 200, height: 400 });
  expect(tokenIdsInside(tokens, rectBetween([300, 400], [100, 0]))).toEqual(["a"]);
  expect(tokenIdsInside(tokens, rectBetween([900, 400], [300, 100]))).toEqual(["b", "c"]);
  expect(isOnToken([400, 300], tokens, 100)).toBe(true);
  expect(isOnToken([210, 50], tokens, 100)).toBe(false);
});
