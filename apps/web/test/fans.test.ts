import { expect, test } from "vitest";
import { toTriangles } from "../src/rendering/fans.ts";

test("each side of an area makes a triangle with its center", () => {
  const { positions, indices } = toTriangles([
    {
      center: [1, 1],
      polygon: [
        [0, 0],
        [2, 0],
        [1, 3],
      ],
    },
    { center: [9, 9], polygon: [] },
    {
      center: [5, 5],
      polygon: [
        [4, 4],
        [6, 4],
        [6, 6],
        [4, 6],
      ],
    },
  ]);
  expect([...positions.subarray(0, 8)]).toEqual([1, 1, 0, 0, 2, 0, 1, 3]);
  expect([...indices]).toEqual([
    ...[0, 1, 2, 0, 2, 3, 0, 3, 1],
    ...[4, 5, 6, 4, 6, 7, 4, 7, 8, 4, 8, 5],
  ]);
});
