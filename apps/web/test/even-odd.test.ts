import { pointInPolygon, pointSegmentDistance, segment, type Point } from "@lucerna/engine";
import { expect, test } from "vitest";
import { fillEvenOdd } from "../src/rendering/even-odd.ts";
import type { Triangles } from "../src/rendering/fans.ts";

/** How many triangles hold the point. */
function countAt({ positions, indices }: Triangles, [x, y]: Point): number {
  const at = (i: number): Point => {
    const vertex = indices[i] ?? 0;
    return [positions[2 * vertex] ?? 0, positions[2 * vertex + 1] ?? 0];
  };
  let count = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const corners = [at(i), at(i + 1), at(i + 2)] as const;
    const turns = corners.map((a, k) => {
      const b = corners[(k + 1) % 3] ?? a;
      return (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
    });
    // One without an area covers nothing.
    if (turns.reduce((sum, turn) => sum + turn, 0) === 0) continue;
    if (turns.every((turn) => turn >= 0) || turns.every((turn) => turn <= 0)) count++;
  }
  return count;
}

const STAR = Array.from({ length: 5 }, (_, i): Point => {
  const angle = (i * 4 * Math.PI) / 5;
  return [50 + 45 * Math.sin(angle), 50 - 45 * Math.cos(angle)];
});

test.each<[string, Point[]]>([
  [
    "square",
    [
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ],
  ],
  [
    "the same, the other way round",
    [
      [10, 90],
      [90, 90],
      [90, 10],
      [10, 10],
    ],
  ],
  [
    "concave",
    [
      [10, 10],
      [90, 10],
      [90, 90],
      [60, 90],
      [50, 30],
      [40, 90],
      [10, 90],
    ],
  ],
  [
    "bow tie",
    [
      [10, 10],
      [90, 90],
      [90, 10],
      [10, 90],
    ],
  ],
  ["star with an empty middle", STAR],
  [
    "two turns around the same square",
    [
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
      [10, 10],
      [90, 10],
      [90, 90],
      [10, 90],
    ],
  ],
  ["zigzag", Array.from({ length: 14 }, (_, i) => [(i * 37) % 97, (i * 61) % 89])],
])("fills a polygon as the engine does: %s", (_, polygon) => {
  const triangles = fillEvenOdd(polygon);
  let checked = 0;
  const wrong: Point[] = [];
  for (let x = 0.5; x < 100; x += 1.7) {
    for (let y = 0.3; y < 100; y += 1.9) {
      const point: Point = [x, y];
      const isNearSide = polygon.some(
        (a, i) =>
          pointSegmentDistance(x, y, segment(a, polygon[(i + 1) % polygon.length] ?? a)) < 0.01,
      );
      if (isNearSide) continue;
      checked++;
      if (countAt(triangles, point) > 0 !== pointInPolygon(point, polygon)) wrong.push(point);
    }
  }
  expect(wrong).toEqual([]);
  expect(checked).toBeGreaterThan(2000);
});

test("a polygon without an inside has no triangles", () => {
  expect(fillEvenOdd([]).indices).toHaveLength(0);
  expect(
    fillEvenOdd([
      [1, 5],
      [9, 5],
      [4, 5],
    ]).indices,
  ).toHaveLength(0);
});
