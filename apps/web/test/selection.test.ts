import type { Point } from "@lucerna/engine";
import type { Creature } from "@lucerna/schema";
import { expect, test } from "vitest";
import { isOnToken, rectBetween, tokenIdsInside } from "../src/gm/selection.ts";
import type { SceneToken } from "../src/map/map-model.ts";

const token = (id: string, position: Point, size = 1): SceneToken => ({
  id,
  position,
  size,
  isHidden: false,
  creature: {} as Creature,
});

test("a rectangle takes the tokens with their middle inside, drawn in any direction", () => {
  const tokens = [token("a", [150, 50]), token("b", [850, 150]), token("c", [320, 300], 2)];
  expect(rectBetween([300, 400], [100, 0])).toEqual({ x: 100, y: 0, width: 200, height: 400 });
  expect(tokenIdsInside(tokens, rectBetween([300, 400], [100, 0]))).toEqual(["a"]);
  expect(tokenIdsInside(tokens, rectBetween([900, 400], [300, 100]))).toEqual(["b", "c"]);
  expect(isOnToken([400, 300], tokens, 100)).toBe(true);
  expect(isOnToken([210, 50], tokens, 100)).toBe(false);
});
