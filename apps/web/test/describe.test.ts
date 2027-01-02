import type { Point } from "@lucerna/schema";
import type { TFunction } from "i18next";
import { expect, test } from "vitest";
import { describePoint } from "../src/gm/editor/describe.ts";
import { squareAt } from "../src/rendering/squares.ts";

const t = ((_: string, { x, y }: { x: number; y: number }) => [x, y]) as unknown as TFunction;
const IMAGE = { width: 700, height: 700 };

test.each([0, 0.3, 30, 50, 69.7, 69.99, -0.3])("with the grid at %f, places and columns agree", (offset) => {
  const grid = { size: 70, offsetX: offset, offsetY: offset };
  for (let value = 110; value < 600; value += 70) {
    const point: Point = [value, value];
    const { column, row } = squareAt(point, IMAGE, grid);
    const [x, y] = describePoint(t, point, { grid }) as unknown as Point;
    expect([Math.floor(x), Math.floor(y)]).toEqual([column, row]);
  }
}); // prettier-ignore

test("a grid that starts a fraction of a pixel before the image begins at 0", () => {
  const grid = { size: 70, offsetX: 69.7, offsetY: 0.3 };
  expect(describePoint(t, [0, 0], { grid })).toEqual([0, 0]);
  expect(describePoint(t, [139.7, 140.3], { grid })).toEqual([2, 2]);
});
