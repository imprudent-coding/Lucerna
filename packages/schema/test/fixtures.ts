import { readFileSync } from "node:fs";
import type { SceneError } from "../src/index.ts";

/** The example in the specification, read from there so that the two cannot drift. */
export const specExample: unknown = JSON.parse(
  /```json\n(.*?)```/s.exec(
    readFileSync(new URL("../../../docs/SPEC.md", import.meta.url), "utf8"),
  )?.[1] ?? "",
);

/** A small valid file: a wall, a door on it, a light and a zone, in a 100×80 image. */
const base = {
  format: "vtt-scene",
  version: 1,
  image: { width: 100, height: 80 },
  grid: { size: 10 },
};
const wall = {
  id: "w1",
  points: [
    [10, 10],
    [60, 10],
  ],
};
const door = { id: "o1", type: "door", from: [20, 10], to: [30, 10], state: "closed" };
const light = { id: "l1", position: [30, 30], bright: 4, dim: 4 };
const zone = {
  id: "z1",
  type: "indoor",
  polygon: [
    [10, 10],
    [60, 10],
    [60, 50],
  ],
};
const without = (object: object, key: string) =>
  Object.fromEntries(Object.entries(object).filter(([name]) => name !== key));

export const validFiles: Record<string, unknown> = {
  "the spec example": specExample,
  "no elements": base,
  "every list empty": { ...base, walls: [], openings: [], lights: [], zones: [] },
  "default values": { ...base, walls: [wall], openings: [door], lights: [light], zones: [zone] },
  "note and confidence on every element": {
    ...base,
    walls: [{ ...wall, note: "n", confidence: 0 }],
    openings: [{ ...door, note: "n", confidence: 1 }],
    lights: [{ ...light, note: "", confidence: 0.5 }],
    zones: [{ ...zone, note: "n", confidence: 0.9 }],
  },
  "every kind of opening": {
    ...base,
    walls: [wall],
    openings: [
      { ...door, id: "open", state: "open" },
      { ...door, id: "closed" },
      { ...door, id: "secret", type: "secret_door" },
      { ...without(door, "state"), id: "secret-short", type: "secret_door" },
      { ...without(door, "state"), id: "window", type: "window" },
    ],
  },
  "zones that cross themselves, even with parts that cancel out": {
    ...base,
    zones: [
      {
        ...zone,
        polygon: [
          [0, 0],
          [10, 10],
          [10, 0],
          [0, 10],
        ],
      },
      {
        ...zone,
        id: "z2",
        polygon: [
          [0, 0],
          [10, 0],
          [0, 0],
          [0, 10],
        ],
      },
    ],
  },
  "points on the edges of the image, closed wall, fractions": {
    ...base,
    grid: { size: 9.5, offsetX: -3.25, offsetY: 0 },
    walls: [
      {
        id: "w1",
        points: [
          [0, 0],
          [100, 0],
          [100, 80],
          [0.5, 79.5],
          [0, 0],
        ],
      },
    ],
  },
};

interface InvalidFile {
  input: unknown;
  errors: SceneError[];
  /** True for the rules that JSON Schema cannot express. */
  passesJsonSchema?: true;
}

const big = 1_000_000;

export const invalidFiles: Record<string, InvalidFile> = {
  "a list": { input: [], errors: [{ code: "not_an_object", path: [], params: {} }] },
  null: { input: null, errors: [{ code: "not_an_object", path: [], params: {} }] },
  text: { input: "{}", errors: [{ code: "not_an_object", path: [], params: {} }] },
  "another format, whose other errors are not reported": {
    input: { format: "uvtt", lights: 3 },
    errors: [{ code: "wrong_format", path: ["format"], params: { expected: "vtt-scene" } }],
  },
  "no format": {
    input: without(base, "format"),
    errors: [{ code: "wrong_format", path: ["format"], params: { expected: "vtt-scene" } }],
  },
  "a later version": {
    input: { ...base, version: 2, added: true },
    errors: [
      { code: "unsupported_version", path: ["version"], params: { supported: 1, received: 2 } },
    ],
  },
  "missing fields": {
    input: {
      format: "vtt-scene",
      image: { width: 100 },
      openings: [without(door, "type"), { ...without(door, "state"), id: "o2" }],
      lights: [without(light, "bright")],
      zones: [without(zone, "id")],
    },
    errors: [
      { code: "missing_field", path: ["version"], params: {} },
      { code: "missing_field", path: ["image", "height"], params: {} },
      { code: "missing_field", path: ["grid"], params: {} },
      { code: "missing_field", path: ["openings", 0, "type"], params: {} },
      { code: "missing_field", path: ["openings", 1, "state"], params: {} },
      { code: "missing_field", path: ["lights", 0, "bright"], params: {} },
      { code: "missing_field", path: ["zones", 0, "id"], params: {} },
    ],
  },
  "wrong types": {
    input: {
      ...base,
      version: "1",
      image: { width: 100.5, height: 80 },
      grid: 10,
      walls: [
        {
          id: 7,
          points: [
            [1, 2, 3],
            [1, "2"],
          ],
        },
        "wall",
      ],
      openings: [{ ...door, type: 1 }],
      lights: {},
    },
    errors: [
      { code: "wrong_type", path: ["version"], params: { expected: "number" } },
      { code: "wrong_type", path: ["image", "width"], params: { expected: "integer" } },
      { code: "wrong_type", path: ["grid"], params: { expected: "object" } },
      { code: "wrong_type", path: ["walls", 0, "id"], params: { expected: "string" } },
      { code: "wrong_type", path: ["walls", 0, "points", 0], params: { expected: "point" } },
      { code: "wrong_type", path: ["walls", 0, "points", 1, 1], params: { expected: "number" } },
      { code: "wrong_type", path: ["walls", 1], params: { expected: "object" } },
      { code: "wrong_type", path: ["openings", 0, "type"], params: { expected: "string" } },
      { code: "wrong_type", path: ["lights"], params: { expected: "array" } },
    ],
  },
  "texts that are not allowed": {
    input: {
      ...base,
      openings: [
        { ...door, type: "gate" },
        { ...door, id: "o2", state: "locked" },
        { ...door, id: "o3", type: "secret_door", state: "open" },
      ],
      zones: [{ ...zone, type: "outdoor" }],
    },
    errors: [
      {
        code: "invalid_value",
        path: ["openings", 0, "type"],
        params: { allowed: ["door", "secret_door", "window"] },
      },
      {
        code: "invalid_value",
        path: ["openings", 1, "state"],
        params: { allowed: ["open", "closed"] },
      },
      { code: "invalid_value", path: ["openings", 2, "state"], params: { allowed: ["closed"] } },
      { code: "invalid_value", path: ["zones", 0, "type"], params: { allowed: ["indoor"] } },
    ],
  },
  "values out of range": {
    input: {
      ...base,
      image: { width: 0, height: big },
      grid: { size: 0, offsetX: big },
      walls: [
        {
          id: "",
          confidence: 1.1,
          points: [
            [-big, 0],
            [0, 0],
          ],
        },
      ],
      lights: [{ ...light, bright: -1, dim: big, note: "n".repeat(2_001) }],
    },
    errors: [
      { code: "out_of_range", path: ["image", "width"], params: { of: "value", min: 1 } },
      { code: "out_of_range", path: ["image", "height"], params: { of: "value", max: 65_536 } },
      { code: "out_of_range", path: ["grid", "size"], params: { of: "value", min: 1 } },
      { code: "out_of_range", path: ["grid", "offsetX"], params: { of: "value", max: 65_536 } },
      { code: "out_of_range", path: ["walls", 0, "id"], params: { of: "length", min: 1 } },
      { code: "out_of_range", path: ["walls", 0, "confidence"], params: { of: "value", max: 1 } },
      {
        code: "out_of_range",
        path: ["walls", 0, "points", 0, 0],
        params: { of: "value", min: -65_536 },
      },
      { code: "out_of_range", path: ["lights", 0, "note"], params: { of: "length", max: 2_000 } },
      { code: "out_of_range", path: ["lights", 0, "bright"], params: { of: "value", min: 0 } },
      { code: "out_of_range", path: ["lights", 0, "dim"], params: { of: "value", max: 1_000 } },
    ],
  },
  "integers beyond the safe ones, reported once": {
    input: { ...base, image: { width: 1e300, height: -1e300 } },
    errors: [
      { code: "out_of_range", path: ["image", "width"], params: { of: "value", max: 65_536 } },
      { code: "out_of_range", path: ["image", "height"], params: { of: "value", min: 1 } },
    ],
  },
  "too many elements": {
    input: { ...base, walls: Array<unknown>(5_001).fill(null) },
    errors: [{ code: "out_of_range", path: ["walls"], params: { of: "count", max: 5_000 } }],
  },
  "too many points in a wall": {
    input: { ...base, walls: [{ id: "w1", points: Array<unknown>(5_001).fill([1, 1]) }] },
    errors: [
      { code: "out_of_range", path: ["walls", 0, "points"], params: { of: "count", max: 5_000 } },
    ],
  },
  "too many points in total": {
    input: {
      ...base,
      walls: Array.from({ length: 13 }, (_, index) => ({
        id: `w${index}`,
        points: Array.from({ length: 4_000 }, (_, x) => [x % 100, 1]),
      })),
    },
    errors: [
      {
        code: "out_of_range",
        path: ["walls", 12, "points"],
        params: { of: "total_points", max: 50_000 },
      },
    ],
    passesJsonSchema: true,
  },
  "unknown keys, at every level": {
    input: {
      ...base,
      image: { ...base.image, name: "cave.png" },
      effects: [],
      openings: [{ ...door, type: "window" }],
      lights: [{ ...light, colour: "#ffffff" }],
    },
    errors: [
      { code: "unknown_key", path: ["image", "name"], params: { key: "name" } },
      { code: "unknown_key", path: ["effects"], params: { key: "effects" } },
      { code: "unknown_key", path: ["openings", 0, "state"], params: { key: "state" } },
      { code: "unknown_key", path: ["lights", 0, "colour"], params: { key: "colour" } },
    ],
  },
  "the same id in two lists": {
    input: { ...base, walls: [wall], zones: [{ ...zone, id: "w1" }] },
    errors: [{ code: "duplicate_id", path: ["zones", 0, "id"], params: { id: "w1" } }],
    passesJsonSchema: true,
  },
  "points outside the image": {
    input: {
      ...base,
      walls: [
        {
          id: "w1",
          points: [
            [10, 10],
            [100.1, 10],
          ],
        },
      ],
      openings: [{ ...door, from: [-1, 10], to: [20, 81] }],
      lights: [{ ...light, position: [0, -0.5] }],
      zones: [
        {
          ...zone,
          polygon: [
            [0, 0],
            [50, 0],
            [50, 90],
          ],
        },
      ],
    },
    errors: [
      ["walls", 0, "points", 1],
      ["openings", 0, "from"],
      ["openings", 0, "to"],
      ["lights", 0, "position"],
      ["zones", 0, "polygon", 2],
    ].map((path) => ({ code: "point_outside_image", path, params: { width: 100, height: 80 } })),
    passesJsonSchema: true,
  },
  "too few points": {
    input: {
      ...base,
      walls: [{ id: "w1", points: [[1, 1]] }],
      zones: [{ ...zone, polygon: zone.polygon.slice(1) }],
    },
    errors: [
      { code: "degenerate_geometry", path: ["walls", 0, "points"], params: {} },
      { code: "degenerate_geometry", path: ["zones", 0, "polygon"], params: {} },
    ],
  },
  "no length or no area": {
    input: {
      ...base,
      walls: [
        {
          id: "w1",
          points: [
            [5, 5],
            [5, 5],
          ],
        },
      ],
      openings: [{ ...door, to: door.from }],
      zones: [
        {
          ...zone,
          id: "two distinct points",
          polygon: [
            [0, 0],
            [9, 9],
            [0, 0],
          ],
        },
        {
          ...zone,
          id: "on a line",
          polygon: [
            [0.1, 0.3],
            [1.1, 3.3],
            [20.1, 60.3],
          ],
        },
      ],
    },
    errors: [
      { code: "degenerate_geometry", path: ["walls", 0, "points"], params: {} },
      { code: "degenerate_geometry", path: ["openings", 0], params: {} },
      { code: "degenerate_geometry", path: ["zones", 0, "polygon"], params: {} },
      { code: "degenerate_geometry", path: ["zones", 1, "polygon"], params: {} },
    ],
    passesJsonSchema: true,
  },
  "bad colors": {
    input: {
      ...base,
      lights: ["red", "#fff", "#ffb066\n"].map((color, index) => ({
        ...light,
        id: `l${index}`,
        color,
      })),
    },
    errors: [0, 1, 2].map((index) => ({
      code: "bad_color",
      path: ["lights", index, "color"],
      params: {},
    })),
  },
};
