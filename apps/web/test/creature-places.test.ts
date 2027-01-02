import type { Point } from "@lucerna/engine";
import { expect, test } from "vitest";
import { findPlaces } from "../src/gm/creatures/places.ts";

const map = { width: 1200, height: 900 };
const grid = { size: 100, offsetX: 0, offsetY: 0 };

/** No two tokens share a square, and all are on the map. */
function check(places: readonly Point[], sizes: readonly number[]) {
  for (const [i, [x, y]] of places.entries()) {
    const half = ((sizes[i] ?? 1) * grid.size) / 2;
    expect(x - half).toBeGreaterThanOrEqual(0);
    expect(y - half).toBeGreaterThanOrEqual(0);
    expect(x + half).toBeLessThanOrEqual(map.width);
    expect(y + half).toBeLessThanOrEqual(map.height);
    for (const [j, other] of places.entries()) {
      if (i === j) continue;
      const reach = (((sizes[i] ?? 1) + (sizes[j] ?? 1)) * grid.size) / 2;
      const isApart = Math.abs(x - other[0]) >= reach || Math.abs(y - other[1]) >= reach;
      expect(isApart).toBe(true);
    }
  }
}

test("one token goes in the square of the target", () => {
  expect(findPlaces([1], [312, 188], [], map, grid)).toEqual([[350, 150]]);
});

test("a taken square is left to who has it", () => {
  const taken = [{ position: [350, 150] as const, size: 1 }];
  const [place] = findPlaces([1], [350, 150], taken, map, grid);
  expect(place).toEqual([350, 50]);
});

test.each([
  ["in the middle", [350, 250]],
  ["in a corner", [0, 0]],
  ["beyond the border", [5000, -300]],
] as const)("a group stays together %s", (_, target) => {
  const sizes = [1, 1, 2, 1, 1, 3];
  const places = findPlaces(sizes, target, [], map, grid);
  check(places, sizes);
});

test("nine tokens fill the nine squares around the target", () => {
  const places = findPlaces(Array<number>(9).fill(1), [350, 250], [], map, grid);
  check(places, Array<number>(9).fill(1));
  for (const [x, y] of places) {
    expect(Math.max(Math.abs(x - 350), Math.abs(y - 250))).toBeLessThanOrEqual(100);
  }
});

test("without free squares the token goes on the target", () => {
  const small = { width: 200, height: 100 };
  const places = findPlaces([1, 1, 1], [50, 50], [], small, grid);
  expect(places).toEqual([[50, 50], [150, 50], [50, 50]]); // prettier-ignore
});

test("a full large map is searched in a moment", () => {
  const large = { width: 10_000, height: 10_000 };
  const start = performance.now();
  const places = findPlaces(Array<number>(300).fill(1), [5000, 5000], [], large, grid);
  expect(new Set(places.map(String)).size).toBe(300);
  expect(performance.now() - start).toBeLessThan(2000);
});
