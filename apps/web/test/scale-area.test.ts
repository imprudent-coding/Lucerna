import { expect, test } from "vitest";
import {
  areaBetween,
  areaInside,
  cornerOf,
  CORNERS,
  extendArea,
  moveCorner,
  normalizeGrid,
  pointsOf,
} from "../src/gm/tools/scale/area.ts";

const IMAGE = { width: 6600, height: 4000 };
const THREE = { columns: 3, rows: 3 };

test("a rectangle drawn in any direction has whole squares", () => {
  const expected = { x: 100, y: 200, size: 70, ...THREE };
  expect(areaBetween([[100, 200], [310, 410]], THREE)).toEqual(expected); // prettier-ignore
  expect(areaBetween([[310, 410], [100, 200]], THREE)).toEqual(expected); // prettier-ignore
  expect(areaBetween([[310, 200], [100, 410]], THREE)).toEqual(expected); // prettier-ignore
  // An error of the hand on one side is halved.
  expect(areaBetween([[100, 200], [316, 410]], THREE).size).toBe(71); // prettier-ignore
  // The number of squares can come after the rectangle, one side at a time.
  const drawn = pointsOf(areaBetween([[0, 0], [500, 300]], { columns: 5, rows: 3 })); // prettier-ignore
  expect(areaBetween(drawn, { columns: 10, rows: 6 }).size).toBe(50);
});

test("a corner moves and the opposite one stays", () => {
  const area = { x: 100, y: 200, size: 70, ...THREE };
  for (const corner of CORNERS) {
    const [x, y] = cornerOf(area, corner);
    const opposite = cornerOf(area, ((corner + 2) % 4) as typeof corner);
    const away = (at: number, from: number) => at + Math.sign(at - from) * 30;
    const moved = areaBetween(moveCorner(area, corner, [away(x, opposite[0]), away(y, opposite[1])]), THREE); // prettier-ignore
    expect(moved.size).toBeCloseTo(80);
    expect(cornerOf(moved, ((corner + 2) % 4) as typeof corner)).toEqual(opposite);
    // It does not go over the other side.
    const crossed = areaBetween(moveCorner(area, corner, [away(opposite[0], x), away(opposite[1], y)]), THREE); // prettier-ignore
    expect(cornerOf(crossed, ((corner + 2) % 4) as typeof corner)).toEqual(opposite);
  }
});

test("it is extended where there is more room, until the whole map", () => {
  const start = { x: 400, y: 3200, size: 200, ...THREE };
  const first = extendArea(start, IMAGE);
  expect(first).toEqual({ area: { x: 400, y: 1400, size: 200, columns: 12, rows: 12 }, corner: 1 });
  const second = first && extendArea(first.area, IMAGE);
  expect(second?.area).toMatchObject({ columns: 31, rows: 19, y: 0 });
  const third = second && extendArea(second.area, IMAGE);
  expect(third?.area).toMatchObject({ x: 0, y: 0, columns: 33, rows: 20 });
  expect(third && extendArea(third.area, IMAGE)).toBeNull();
});

test("the grid keeps its lines and a size that can be used", () => {
  expect(normalizeGrid({ size: 70, offsetX: -10, offsetY: 150 }, IMAGE)).toEqual({ size: 70, offsetX: 60, offsetY: 10 }); // prettier-ignore
  expect(normalizeGrid({ size: 0, offsetX: 3, offsetY: 9 }, IMAGE)).toEqual({ size: 8, offsetX: 3, offsetY: 1 }); // prettier-ignore
  expect(normalizeGrid({ size: 1e9, offsetX: 0, offsetY: 0 }, IMAGE).size).toBe(6600);
});

test("an area placed by the program is on the lines, near the middle", () => {
  const area = areaInside({ x: 0, y: 0, width: 1000, height: 1000 }, { size: 70, offsetX: 5, offsetY: 9 }, THREE); // prettier-ignore
  expect([(area.x - 5) % 70, (area.y - 9) % 70]).toEqual([0, 0]);
  expect(Math.abs(area.x + 105 - 500)).toBeLessThanOrEqual(35);
});
