import { describe, expect, test } from "vitest";
import { parseVttScene, type Opening, type VttScene } from "../src/index.ts";
import { invalidFiles, specExample, validFiles } from "./fixtures.ts";

function parseValid(input: unknown) {
  const result = parseVttScene(input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result;
}

const scene = {
  format: "vtt-scene",
  version: 1,
  image: { width: 1000, height: 1000 },
  grid: { size: 50 },
};

test("the spec example is returned unchanged, with its uncertain door", () => {
  const { scene, review } = parseValid(specExample);
  expect(scene).toEqual(specExample);
  expect(review).toEqual([
    { reason: "low_confidence", kind: "opening", id: "o1", confidence: 0.7 },
  ]);
});

test.each(Object.entries(validFiles))("accepts %s", (_, input) => {
  expect(parseVttScene(input)).toMatchObject({ ok: true });
});

test.each(Object.entries(invalidFiles))("rejects %s", (_, { input, errors }) => {
  const result = parseVttScene(input);
  expect(result).toEqual({ ok: false, errors: expect.any(Array) as unknown, truncated: false });
  if (!result.ok) {
    expect(result.errors).toHaveLength(errors.length);
    expect(result.errors).toEqual(expect.arrayContaining(errors));
  }
});

test("fills in the optional fields", () => {
  const { scene } = parseValid(validFiles["default values"]);
  expect(scene.grid).toEqual({ size: 10, offsetX: 0, offsetY: 0 });
  expect(scene.lights[0]?.color).toBe("#ffffff");
  expect(parseValid(validFiles["no elements"]).scene).toMatchObject({
    walls: [],
    openings: [],
    lights: [],
    zones: [],
  });
});

test("opening types exclude impossible states", () => {
  const { scene } = parseValid(validFiles["every kind of opening"]);
  expect(scene.openings.map((opening) => "state" in opening && opening.state)).toEqual([
    "open",
    "closed",
    "closed",
    "closed",
    false,
  ]);

  const ends = { id: "o", from: [0, 0], to: [1, 0] } satisfies Partial<Opening>;
  // @ts-expect-error A secret door is never open.
  const secret: Opening = { ...ends, type: "secret_door", state: "open" };
  // @ts-expect-error A window has no state.
  const window: Opening = { ...ends, type: "window", state: "closed" };
  // @ts-expect-error A door always has a state.
  const door: Opening = { ...ends, type: "door" };
  expect([secret, window, door]).toHaveLength(3);
});

test.each([NaN, Infinity, -Infinity])("rejects %s", (value) => {
  const input = { ...scene, walls: [{ id: "w", points: [[value, 0], [1, 1]] }] }; // prettier-ignore
  expect(parseVttScene(input)).toMatchObject({
    errors: [{ code: "wrong_type", path: ["walls", 0, "points", 0, 0] }],
  });
});

test("JSON keys with a special meaning in JavaScript are unknown keys", () => {
  const input: unknown = JSON.parse(
    JSON.stringify(scene).replace("{", '{ "__proto__": {}, "constructor": 1, '),
  );
  expect(parseVttScene(input)).toMatchObject({
    errors: [
      { code: "unknown_key", path: ["__proto__"] },
      { code: "unknown_key", path: ["constructor"] },
    ],
  });
});

describe("review", () => {
  test("starts below 0.8, and skips elements without a confidence", () => {
    const light = { position: [1, 1], bright: 1, dim: 1 };
    const { review } = parseValid({
      ...scene,
      lights: [
        { ...light, id: "a", confidence: 0.8 },
        { ...light, id: "b", confidence: 0.79 },
        { ...light, id: "c" },
      ],
    });
    expect(review).toEqual([
      { reason: "low_confidence", kind: "light", id: "b", confidence: 0.79 },
    ]);
  });

  const walls = [
    {
      id: "corner",
      points: [
        [100, 100],
        [200, 100],
        [300, 100],
        [300, 300],
      ],
    },
    {
      id: "next",
      points: [
        [100, 100],
        [50, 100],
      ],
    },
    {
      id: "parallel",
      points: [
        [100, 200],
        [200, 200],
      ],
    },
    {
      id: "oblique",
      points: [
        [500, 500],
        [800, 900],
      ],
    },
  ];

  test.each([
    ["inside a segment", [120, 100], [150, 100], true],
    ["reversed", [150, 100], [120, 100], true],
    ["across a vertex of the wall", [180, 100], [220, 100], true],
    ["across two walls", [80, 100], [120, 100], true],
    ["on an oblique wall", [560, 580], [620, 660], true],
    ["within the tolerance", [120, 102], [150, 98], true],
    ["beyond the tolerance", [120, 103], [150, 103], false],
    ["past the end of the wall", [20, 100], [80, 100], false],
    ["around a corner", [280, 100], [300, 120], false],
    ["from wall to wall through the room", [150, 100], [150, 200], false],
    ["far from any wall", [700, 100], [750, 100], false],
    ["tiny and far from any wall", [700, 100], [701, 100], false],
  ])("opening %s", (_, from, to, onWall) => {
    const { review } = parseValid({
      ...scene,
      walls,
      openings: [{ id: "o", type: "window", from, to }],
    });
    expect(review).toEqual(
      onWall ? [] : [{ reason: "opening_not_on_wall", kind: "opening", id: "o" }],
    );
  });
});

describe("hostile files", () => {
  const point = [1, 1];
  const million = 1_000_000;
  const files: Record<string, () => unknown> = {
    "a million walls": () => ({ ...scene, walls: Array(million).fill({}) }),
    "a million bad points": () => ({
      ...scene,
      walls: [{ id: "w", points: Array(million).fill("x") }],
    }),
    "a point with a million coordinates": () => ({
      ...scene,
      lights: [{ id: "l", position: Array(million).fill("x"), bright: 1, dim: 1 }],
    }),
    "many walls with many bad points": () => ({
      ...scene,
      walls: Array(5_000).fill({ id: "w", points: Array(5_000).fill([-1, "x"]) }),
    }),
    "many unknown keys with long names": () => ({
      ...scene,
      ...Object.fromEntries(
        Array.from({ length: 100_000 }, (_, index) => [`${index}${"k".repeat(200)}`, 1]),
      ),
    }),
    "many duplicates": () => ({ ...scene, walls: Array(5_000).fill({ id: "w", points: [point, [2, 2]] }) }), // prettier-ignore
  };

  test.each(Object.entries(files))("%s: fast, with few short errors", (_, build) => {
    const input = build();
    const start = performance.now();
    const result = parseVttScene(input);
    expect(performance.now() - start).toBeLessThan(1_000);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.length).toBeLessThanOrEqual(100);
    expect(result.truncated).toBe(result.errors.length === 100);
    expect(JSON.stringify(result.errors).length).toBeLessThan(50_000);
  });

  test("a valid file at the limits is fast", () => {
    const step = 1000 / 5_000;
    const input = {
      ...scene,
      walls: Array.from({ length: 10 }, (_, wall) => ({
        id: `w${wall}`,
        points: Array.from({ length: 5_000 }, (_, index) => [index * step, 1]),
      })),
      openings: Array.from({ length: 1_000 }, (_, index) => ({
        id: `o${index}`,
        type: "window",
        from: [0, 1],
        to: [999, 1],
      })),
    };
    const start = performance.now();
    const { review } = parseValid(input);
    expect(performance.now() - start).toBeLessThan(5_000);
    expect(review).toEqual([]);
  });
});

test("the result is a VttScene", () => {
  const scene: VttScene = parseValid(specExample).scene;
  expect(scene.version).toBe(1);
});
