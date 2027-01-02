import type { Point, Wall } from "@lucerna/schema";
import { provisionalGrid } from "@lucerna/table";
import { expect, test } from "vitest";
import { aim } from "../src/gm/editor/aim.ts";
import { findAt, findSpot, wallIdsInside } from "../src/gm/editor/find.ts";

const image = { fileId: "map", width: 1000, height: 800 };
const grid = { size: 100, offsetX: 0, offsetY: 0 };
const wall = (id: string, ...points: Point[]): Wall => ({ id, points });
const scene = { image, grid, walls: [wall("a", [200, 200], [600, 230]), wall("b", [600, 230], [600, 700])] }; // prettier-ignore
const free = { scale: 1, isSnapping: false };
const snapping = { scale: 1, isSnapping: true };

test("without snapping a point stays where it is, inside the image", () => {
  expect(aim(scene, [203, 204], free)).toEqual({ point: [203, 204], to: null });
  expect(aim(scene, [-5, 900], free)).toEqual({ point: [0, 800], to: null });
});

test("a point goes to what is near, and says what it is", () => {
  expect(aim(scene, [205, 205], snapping)).toEqual({ point: [200, 200], to: "corner" });
  expect(aim(scene, [607, 405], snapping)).toEqual({ point: [600, 400], to: "wall" });
  expect(aim(scene, [305, 495], snapping)).toEqual({ point: [300, 500], to: "grid" });
  expect(aim(scene, [355, 495], snapping)).toEqual({ point: [350, 500], to: "half" });
  expect(aim(scene, [325, 525], snapping)).toEqual({ point: [325, 525], to: null });
});

test("from far away the grid leaves room between its points", () => {
  const far = { scale: 0.2, isSnapping: true };
  expect(aim(scene, [322, 525], far).to).toBe(null);
  expect(aim(scene, [312, 510], far).to).toBe("grid");
});

test("a grid that nobody has set attracts nothing", () => {
  const unknown = { ...scene, grid: provisionalGrid(image) };
  expect(aim(unknown, [3, 3], snapping).to).toBe(null);
  expect(aim(unknown, [205, 205], snapping).to).toBe("corner");
});

test.each<[Point, Point, string | null]>([
  [[490, 510], [500, 500], "grid"],
  [[390, 395], [400, 400], "grid"],
  [[303, 90], [300, 100], "grid"],
  [[120, 650], [135, 665], null],
])("a straight line towards %j goes to %j", (raw, expected, on) => {
  const { point, to } = aim({ ...scene, walls: [] }, raw, {
    ...snapping,
    straightFrom: [300, 500],
  });
  expect(point[0]).toBeCloseTo(expected[0]);
  expect(point[1]).toBeCloseTo(expected[1]);
  expect(to).toBe(on);
});

test("a straight line from outside the grid stops on its lines and on walls", () => {
  const from: Point = [317, 423];
  expect(aim(scene, [404, 430], { ...snapping, straightFrom: from })).toEqual({ point: [400, 423], to: "grid" }); // prettier-ignore
  expect(aim(scene, [593, 430], { ...snapping, straightFrom: from })).toEqual({ point: [600, 423], to: "wall" }); // prettier-ignore
});

test("a straight line never leaves the image, nor its direction", () => {
  const { point } = aim(scene, [2000, 2300], { ...free, straightFrom: [900, 500] });
  expect(point[0]).toBeCloseTo(1000);
  expect(point[1]).toBeCloseTo(600);
});

test("a corner comes before its walls, except in the middle of a short segment", () => {
  expect(findAt(scene, [604, 238], 12)).toMatchObject({ kind: "corner", point: [600, 230] });
  expect(findAt(scene, [604, 400], 12)).toMatchObject({ kind: "wall", spot: { wallId: "b", index: 0, point: [600, 400] } }); // prettier-ignore
  const short = { walls: [wall("s", [0, 0], [15, 0])] };
  expect(findAt(short, [7, 2], 12)?.kind).toBe("wall");
  expect(findAt(short, [1, 2], 12)?.kind).toBe("corner");
  expect(findAt(scene, [300, 500], 12)).toBe(null);
  expect(findSpot(scene, [300, 500], 12)).toBe(null);
});

test("a rectangle takes the walls that are all inside", () => {
  expect(wallIdsInside(scene, { x: 100, y: 100, width: 550, height: 300 })).toEqual(["a"]);
  expect(wallIdsInside(scene, { x: 100, y: 100, width: 550, height: 650 })).toEqual(["a", "b"]);
});
