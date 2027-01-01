import { expect, test } from "vitest";
import { parseVttScene, rescaleScene } from "../src/index.ts";
import { specExample } from "./fixtures.ts";

function readExample() {
  const result = parseVttScene(specExample);
  if (!result.ok) throw new Error("The spec example must be valid");
  return result.scene;
}
const scene = readExample();

test("rescales every pixel measure and no radius", () => {
  const shifted = { ...scene, grid: { ...scene.grid, offsetX: 10, offsetY: -20 } };
  const result = rescaleScene(shifted, { width: 4200, height: 2800 });
  expect(result).toMatchObject({
    ok: true,
    scene: {
      image: { width: 4200, height: 2800 },
      grid: { size: 140, offsetX: 20, offsetY: -40 },
      walls: [
        {
          id: "w1",
          confidence: 0.95,
          points: [
            [280, 280],
            [1680, 280],
            [1680, 1260],
          ],
        },
      ],
      openings: [{ from: [1680, 700], to: [1680, 840], state: "closed" }],
      lights: [{ position: [980, 770], bright: 4, dim: 4 }],
      zones: [
        {
          polygon: [
            [280, 280],
            [1680, 280],
            [1680, 1260],
            [280, 1260],
          ],
        },
      ],
    },
  });
  expect(scene).toEqual(specExample);
});

test("the same size changes nothing", () => {
  expect(rescaleScene(scene, scene.image)).toEqual({ ok: true, scene });
});

test("accepts a ratio changed by rounding, and keeps points inside the image", () => {
  const small = {
    ...scene,
    image: { width: 100, height: 67 },
    walls: [{ id: "w", points: [[0, 0], [100, 67]] as [number, number][] }], // prettier-ignore
    openings: [],
    lights: [],
    zones: [],
  };
  const result = rescaleScene(small, { width: 2100, height: 1400 });
  expect(result.ok && result.scene.walls[0]?.points[1]).toEqual([2100, 1400]);
  expect(parseVttScene(result.ok && result.scene)).toMatchObject({ ok: true });
});

test.each([
  { width: 1400, height: 2100 },
  { width: 2100, height: 1420 },
  { width: 2100, height: 1380 },
])("reports another aspect ratio: $width×$height", (size) => {
  expect(rescaleScene(scene, size)).toEqual({
    ok: false,
    errors: [
      {
        code: "aspect_ratio_mismatch",
        path: ["image"],
        params: { expectedWidth: 2100, expectedHeight: 1400, ...size },
      },
    ],
    truncated: false,
  });
});

test("reports sizes that no scene can have", () => {
  expect(rescaleScene(scene, { width: 0, height: NaN })).toMatchObject({
    errors: [
      { code: "out_of_range", path: ["image", "width"] },
      { code: "wrong_type", path: ["image", "height"] },
    ],
  });
  expect(rescaleScene(scene, { width: 21, height: 14 })).toMatchObject({
    errors: [{ code: "out_of_range", path: ["grid", "size"] }],
  });
});

test("reports a zone that becomes too small, instead of returning a scene that is not valid", () => {
  const file = {
    format: "vtt-scene",
    version: 1,
    image: { width: 8000, height: 8000 },
    grid: { size: 100 },
    zones: [{ id: "z", type: "indoor", polygon: [[1, 1], [2, 1], [2, 2]] }], // prettier-ignore
  };
  const result = parseVttScene(file);
  if (!result.ok) throw new Error("The file must be valid");
  expect(rescaleScene(result.scene, { width: 1000, height: 1000 })).toEqual({
    ok: false,
    errors: [{ code: "degenerate_geometry", path: ["zones", 0, "polygon"], params: {} }],
    truncated: false,
  });
});
