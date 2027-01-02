import { expect, test } from "vitest";
import { crossesItself, type Point } from "../src/index.ts";
import { createRandom } from "../src/mapgen/random.ts";

test.each<[string, Point[], boolean]>([
  ["a triangle", [[0, 0], [9, 0], [9, 9]], false],
  ["an L", [[0, 0], [9, 0], [9, 4], [4, 4], [4, 9], [0, 9]], false],
  ["a square that repeats its first point, and another", [[0, 0], [9, 0], [9, 0], [9, 9], [0, 9], [0, 0]], false],
  ["a corner in the middle of a side", [[0, 0], [5, 0], [9, 0], [9, 9]], false],
  ["a bow tie", [[0, 0], [9, 9], [9, 0], [0, 9]], true],
  ["a side that goes back on itself", [[0, 0], [9, 0], [5, 0], [5, 9]], true],
  ["a corner that touches another side", [[0, 0], [9, 0], [9, 9], [5, 0], [0, 9]], true],
  ["two parts that share a corner", [[0, 0], [4, 4], [9, 4], [9, 9], [4, 4], [0, 9]], true],
])("%s", (_, polygon, expected) => {
  for (let start = 0; start < polygon.length; start++) {
    const turned = [...polygon.slice(start), ...polygon.slice(0, start)];
    expect(crossesItself(turned)).toBe(expected);
    expect(crossesItself(turned.toReversed())).toBe(expected);
  }
}); // prettier-ignore

test("points sorted around a center never cross, and two swapped ones far apart always do", () => {
  const random = createRandom(1);
  for (let run = 0; run < 300; run++) {
    const count = 5 + Math.floor(random.next() * 30);
    const star = Array.from({ length: count }, (_, i): Point => {
      const angle = ((i + random.next() * 0.8) / count) * 2 * Math.PI;
      const radius = 50 + random.next() * 200;
      return [300 + radius * Math.cos(angle), 300 + radius * Math.sin(angle)];
    });
    expect(crossesItself(star)).toBe(false);
  }
  const ring = Array.from({ length: 12 }, (_, i): Point => [100 * Math.cos((i * Math.PI) / 6), 100 * Math.sin((i * Math.PI) / 6)]); // prettier-ignore
  for (let i = 0; i < 12; i++) {
    for (let j = i + 1; j < 12; j++) {
      const swapped = ring.with(i, ring[j] ?? [0, 0]).with(j, ring[i] ?? [0, 0]);
      expect(crossesItself(swapped)).toBe(true);
    }
  }
});

test("the largest zone takes a moment", () => {
  const polygon = Array.from({ length: 5_000 }, (_, i): Point => [500 * Math.cos(i / 800), 500 * Math.sin(i / 800)]); // prettier-ignore
  const start = performance.now();
  expect(crossesItself(polygon)).toBe(false);
  expect(performance.now() - start).toBeLessThan(2_000);
});
