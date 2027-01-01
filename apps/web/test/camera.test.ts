import { expect, test } from "vitest";
import {
  between,
  fitRect,
  limitCamera,
  panBy,
  toMap,
  toScreen,
  visibleRect,
  zoomAt,
  type Camera,
} from "../src/rendering/camera.ts";

const map = { width: 6600, height: 4000 };
const view = { width: 1320, height: 1000 };
const whole = fitRect({ x: 0, y: 0, ...map }, view, map);

test("fits the whole map in the middle of the view", () => {
  expect(whole).toEqual({ center: [3300, 2000], scale: 0.2 });
  expect(toScreen(whole, view, [0, 0])).toEqual([0, 100]);
  expect(visibleRect(whole, view, map)).toEqual({ x: 0, y: 0, ...map });
});

test("shows a whole rectangle, whichever its proportions", () => {
  const tall = { x: 1000, y: 500, width: 100, height: 2000 };
  const camera = fitRect(tall, view, map);
  expect(camera).toEqual({ center: [1050, 1500], scale: 0.5 });
  const shown = visibleRect(camera, view, map);
  expect(shown.y).toBe(500);
  expect(shown.height).toBe(2000);
});

test("positions on the screen and on the map are inverse", () => {
  const camera: Camera = { center: [123, 456], scale: 1.7 };
  const [x, y] = toMap(camera, view, toScreen(camera, view, [1000, 2000]));
  expect(x).toBeCloseTo(1000);
  expect(y).toBeCloseTo(2000);
});

test("a zoom keeps the point under the pointer", () => {
  const anchor = [300, 700] as const;
  const camera: Camera = { center: [3000, 2000], scale: 1 };
  const zoomed = zoomAt(camera, view, map, anchor, 1.5);
  expect(zoomed.scale).toBe(1.5);
  const [x, y] = toMap(zoomed, view, anchor);
  expect([x, y]).toEqual([
    expect.closeTo(toMap(camera, view, anchor)[0]) as number,
    expect.closeTo(toMap(camera, view, anchor)[1]) as number,
  ]);
  // Also half way through an animation.
  const half = toMap(between(camera, zoomed, 0.5), view, anchor);
  expect(half[0]).toBeCloseTo(x);
  expect(half[1]).toBeCloseTo(y);
});

test("at the last zoom the map does not slide", () => {
  const camera: Camera = { center: [3000, 2000], scale: 8 };
  expect(zoomAt(camera, view, map, [0, 0], 2)).toEqual(camera);
});

test("the map cannot be lost, however far it is moved and zoomed", () => {
  let camera = whole;
  for (let i = 0; i < 1000; i++) {
    const far = i % 3 === 0 ? 1e4 : -700;
    camera = panBy(camera, view, map, far, -far);
    camera = zoomAt(camera, view, map, [i % 1320, i % 1000], i % 7 < 3 ? 0.3 : 2);
    const shown = visibleRect(camera, view, map);
    expect(shown.width).toBeGreaterThan(0);
    expect(shown.height).toBeGreaterThan(0);
    expect(camera.scale).toBeGreaterThanOrEqual(0.1);
    expect(camera.scale).toBeLessThanOrEqual(8);
  }
});

test("a small map can be larger than the view", () => {
  const small = { width: 50, height: 50 };
  const fit = fitRect({ x: 0, y: 0, ...small }, view, small);
  expect(fit.scale).toBe(20);
  expect(limitCamera({ ...fit, scale: 1000 }, view, small).scale).toBe(40);
});
