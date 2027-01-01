import { generateMap } from "@lucerna/engine/mapgen";
import type { AmbientLight, Light, Opening, Wall, Zone } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import {
  distance,
  lightLevelAt,
  lightScene,
  lookFrom,
  pointInPolygon,
  prepareObstacles,
  viewPoint,
  type Creature,
  type Point,
} from "../src/index.ts";

/** A map of 20 x 20 squares of 10 pixels. */
const SIZE = 200;
const GRID = 10;

type XY = [number, number];

interface Setup {
  walls?: XY[][];
  openings?: Opening[];
  lights?: Light[];
  zones?: XY[][];
  ambient?: AmbientLight;
}

function setUp({ walls = [], openings = [], lights = [], zones = [], ambient = "night" }: Setup) {
  const obstacles = prepareObstacles({
    image: { width: SIZE, height: SIZE },
    walls: walls.map((points, i): Wall => ({ id: `w${i}`, points })),
    openings,
  });
  const lighting = lightScene(obstacles, {
    grid: { size: GRID, offsetX: 0, offsetY: 0 },
    lights,
    zones: zones.map((polygon, i): Zone => ({ id: `z${i}`, type: "indoor", polygon })),
    ambientLight: ambient,
  });
  return {
    lighting,
    look: (position: Point, other: Partial<Creature> = {}) =>
      lookFrom(obstacles, { id: "c", position, darkvision: 0, contributes: true, ...other }, GRID),
    level: (point: Point) => lightLevelAt(lighting, point),
  };
}

const torch = (position: XY, bright = 4, dim = 4): Light => ({
  id: `l${position.join()}`,
  position,
  bright,
  dim,
  color: "#ffffff",
});

const closedDoor = { type: "door", state: "closed" } as const;
const openDoor = { type: "door", state: "open" } as const;

/** Across the whole map at x = 100. */
const DIVIDER: XY[] = [
  [100, 0],
  [100, SIZE],
];
const inDivider = (kind: typeof closedDoor | typeof openDoor | { type: "window" }): Opening => ({
  id: "o",
  from: [100, 90],
  to: [100, 110],
  ...kind,
});

describe("light levels", () => {
  test("a source gives bright light, then dim light, then nothing", () => {
    const { level } = setUp({ lights: [torch([100, 100])] });
    expect(level([100, 100])).toBe("bright");
    expect(level([140, 100])).toBe("bright");
    expect(level([140.1, 100])).toBe("dim");
    expect(level([180, 100])).toBe("dim");
    expect(level([180.1, 100])).toBe("darkness");
    // Euclidean distance: 56.6 pixels from the source.
    expect(level([140, 140])).toBe("dim");
  });

  test("where lights overlap the brightest wins, whatever their order", () => {
    const lights = [torch([60, 100], 2, 8), torch([100, 100], 4, 0)];
    for (const list of [lights, lights.toReversed()]) {
      const { level } = setUp({ lights: list });
      expect(level([90, 100])).toBe("bright");
      expect(level([50, 100])).toBe("bright");
      expect(level([145, 100])).toBe("dim");
    }
  });

  test("a source without radii lights nothing", () => {
    const { lighting, level } = setUp({ lights: [torch([100, 100], 0, 0)] });
    expect(level([100, 100])).toBe("darkness");
    expect(lighting.lights[0]).toMatchObject({ bright: [], lit: [] });
  });

  test("a source with only dim light has no bright area", () => {
    const { lighting, level } = setUp({ lights: [torch([100, 100], 0, 3)] });
    expect(level([100, 100])).toBe("dim");
    expect(lighting.lights[0]?.bright).toEqual([]);
  });

  test.each([
    ["day", "bright"],
    ["twilight", "dim"],
    ["night", "darkness"],
  ] as const)("outdoors by %s there is %s, indoors darkness", (ambient, outdoors) => {
    const { level } = setUp({
      ambient,
      zones: [
        [
          [20, 20],
          [80, 20],
          [80, 80],
          [20, 80],
        ],
      ],
    });
    expect(level([100, 100])).toBe(outdoors);
    expect(level([50, 50])).toBe("darkness");
  });

  test("light crosses the edge of a zone without a wall", () => {
    const { level } = setUp({
      lights: [torch([100, 100])],
      zones: [
        [
          [110, 0],
          [200, 0],
          [200, 200],
          [110, 200],
        ],
      ],
    });
    expect(level([130, 100])).toBe("bright");
  });

  test("zones that cross themselves, repeat points or have no interior are accepted", () => {
    const { level } = setUp({
      ambient: "day",
      zones: [
        [
          [20, 20],
          [80, 80],
          [80, 20],
          [20, 80],
        ],
        [
          [120, 20],
          [120, 20],
          [180, 20],
          [180, 80],
          [180, 80],
        ],
        [
          [20, 150],
          [180, 150],
          [100, 150],
        ],
      ],
    });
    expect([level([30, 50]), level([70, 50])]).toEqual(["darkness", "darkness"]);
    expect([level([50, 30]), level([50, 70])]).toEqual(["bright", "bright"]);
    expect(level([170, 40])).toBe("darkness");
    expect([level([100, 149]), level([100, 151])]).toEqual(["bright", "bright"]);
  });
});

describe("obstacles", () => {
  test.each([
    ["a wall", [], false],
    ["a closed door", [inDivider(closedDoor)], false],
    [
      "a secret door",
      [{ ...inDivider(closedDoor), type: "secret_door", state: "closed" } as const],
      false,
    ],
    ["an open door", [inDivider(openDoor)], true],
    ["a window", [inDivider({ type: "window" })], true],
  ] as const)("through %s light and sight pass: %#", (_, openings, passes) => {
    const { level, look, lighting } = setUp({
      walls: [DIVIDER],
      openings: [...openings],
      lights: [torch([80, 100])],
    });
    expect(level([120, 100])).toBe(passes ? "bright" : "darkness");
    const view = look([60, 100], { darkvision: 10 });
    expect(viewPoint([view], lighting, [120, 100]) !== null).toBe(passes);
    expect(pointInPolygon([120, 100], view.sight)).toBe(passes);
    expect(pointInPolygon([120, 100], lighting.lights[0]?.lit ?? [])).toBe(passes);
    // Beside the opening the wall is still there.
    expect(level([120, 60])).toBe("darkness");
    expect(viewPoint([view], lighting, [120, 20])).toBeNull();
  });

  test("without walls sight reaches the edges of the map and not beyond", () => {
    const { look, lighting } = setUp({ ambient: "day" });
    const view = look([50, 70]);
    for (const corner of [
      [0, 0],
      [SIZE, 0],
      [SIZE, SIZE],
      [0, SIZE],
    ] as const) {
      expect(viewPoint([view], lighting, corner)).toEqual({ level: "bright", gray: false });
      expect(Math.min(...view.sight.map((p) => distance(p, corner)))).toBeLessThan(1e-5);
    }
    expect(viewPoint([view], lighting, [SIZE + 1, 70])).toBeNull();
  });

  test("a creature on the edge of the map sees the map", () => {
    const { look, lighting } = setUp({ ambient: "day" });
    for (const position of [
      [0, 50],
      [0, 0],
      [SIZE, SIZE],
    ] as const) {
      const view = look(position);
      expect(viewPoint([view], lighting, [120, 130])).not.toBeNull();
      expect(viewPoint([view], lighting, [0, 100])).not.toBeNull();
      expect(pointInPolygon([120, 130], view.sight)).toBe(true);
    }
  });

  test("one wall casts a shadow", () => {
    const { look, lighting } = setUp({
      ambient: "day",
      walls: [
        [
          [100, 80],
          [100, 120],
        ],
      ],
    });
    const view = look([60, 100]);
    expect(viewPoint([view], lighting, [99, 100])).not.toBeNull();
    expect(viewPoint([view], lighting, [100, 100])).toBeNull();
    expect(viewPoint([view], lighting, [150, 100])).toBeNull();
    expect(viewPoint([view], lighting, [150, 50])).not.toBeNull();
  });
});

describe("darkvision", () => {
  const { look, lighting } = setUp({ lights: [torch([100, 100], 1, 1)] });
  const view = look([60, 100], { darkvision: 6 });
  const at = (point: Point) => viewPoint([view], lighting, point);

  test("within range darkness looks dim and is gray", () => {
    expect(at([60, 60])).toEqual({ level: "dim", gray: true });
  });

  test("within range dim looks bright, and lit points are not gray", () => {
    expect(at([82, 100])).toEqual({ level: "bright", gray: false });
    expect(at([95, 100])).toEqual({ level: "bright", gray: false });
  });

  test("out of range only lit points are seen, as they are", () => {
    expect(at([120, 100])).toEqual({ level: "bright", gray: false });
    expect(at([120.1, 100])).toBeNull();
    const shorter = look([60, 100], { darkvision: 2 });
    expect(viewPoint([shorter], lighting, [115, 100])).toEqual({ level: "dim", gray: false });
    expect(viewPoint([shorter], lighting, [60, 79])).toBeNull();
  });

  test("walls stop it", () => {
    const { look, lighting } = setUp({ walls: [DIVIDER] });
    const view = look([90, 100], { darkvision: 6 });
    expect(viewPoint([view], lighting, [110, 100])).toBeNull();
    expect(pointInPolygon([110, 100], view.darkvision)).toBe(false);
  });

  test("its area is the part of the sight within range", () => {
    expect(pointInPolygon([60, 159.8], view.darkvision)).toBe(true);
    expect(view.darkvision.every((p) => distance(p, [60, 100]) < 60 + 1e-9)).toBe(true);
    expect(look([60, 100]).darkvision).toEqual([]);
  });
});

describe("several creatures", () => {
  const { look, lighting } = setUp({ walls: [DIVIDER], lights: [torch([180, 100], 1, 1)] });
  const left = look([50, 100], { id: "left", darkvision: 3 });
  const right = look([150, 100], { id: "right" });

  test("the party sees what any of its creatures sees", () => {
    expect(viewPoint([left], lighting, [180, 100])).toBeNull();
    expect(viewPoint([right], lighting, [180, 100])).not.toBeNull();
    expect(viewPoint([right], lighting, [60, 100])).toBeNull();
    for (const party of [
      [left, right],
      [right, left],
    ]) {
      expect(viewPoint(party, lighting, [180, 100])).toEqual({ level: "bright", gray: false });
      expect(viewPoint(party, lighting, [60, 100])).toEqual({ level: "dim", gray: true });
      expect(viewPoint(party, lighting, [60, 180])).toBeNull();
    }
    expect(viewPoint([], lighting, [180, 100])).toBeNull();
  });

  test("the party sees a point as the creature that sees it best", () => {
    const sharp = look([160, 120], { darkvision: 6 });
    const dim: Point = [165, 100];
    expect(viewPoint([right], lighting, dim)?.level).toBe("dim");
    expect(viewPoint([right, sharp], lighting, dim)?.level).toBe("bright");
    expect(viewPoint([sharp, right], lighting, dim)?.level).toBe("bright");
  });

  test("a creature that does not contribute sees only its own token", () => {
    const blinded = look([150, 100], { darkvision: 6, contributes: false });
    expect(viewPoint([blinded], lighting, [180, 100])).toBeNull();
    expect(viewPoint([blinded], lighting, [151, 100])).toBeNull();
    expect(viewPoint([blinded], lighting, [150, 100])).toEqual({ level: "darkness", gray: false });
    expect([blinded.sight, blinded.darkvision]).toEqual([[], []]);
  });

  test("a creature's own token is visible in total darkness", () => {
    expect(viewPoint([right], lighting, [150, 100])).toEqual({ level: "darkness", gray: false });
    expect(viewPoint([right], lighting, [151, 100])).toBeNull();
    expect(viewPoint([left], lighting, [50, 100])).toEqual({ level: "dim", gray: true });
  });
});

describe("hard cases", () => {
  const day = (walls: XY[][]) => {
    const { look, lighting } = setUp({ walls, ambient: "day" });
    return (from: Point, to: Point) => {
      const view = look(from);
      const seen = viewPoint([view], lighting, to) !== null;
      // Both forms of output agree, away from the boundary.
      expect(pointInPolygon(to, view.sight)).toBe(seen);
      return seen;
    };
  };

  test("nothing passes where two walls touch at a vertex", () => {
    const vertex: XY = [100, 100.1];
    const sees = day([
      [[50.3, 20.7], vertex],
      [vertex, [60.1, 190.3]],
    ]);
    for (let i = -50; i <= 50; i++) {
      const from: Point = [70, 100.1 + i / 7];
      const beyond: Point = [vertex[0] + 30, vertex[1] - (30 * i) / 7 / 30];
      expect(sees(from, beyond)).toBe(false);
    }
  });

  test("nothing passes a T-junction whose stem ends at a rounded point", () => {
    for (let i = 1; i < 50; i++) {
      const junction: XY = [20 + (160 * i) / 50, 40 + (77.7 * i) / 50];
      const sees = day([
        [
          [20, 40],
          [180, 117.7],
        ],
        [junction, [junction[0], 200]],
      ]);
      const from: Point = [junction[0] - 5, junction[1] + 20];
      // Across the foot of the stem, a hair below the bar.
      expect(sees(from, [junction[0] + 1, junction[1] + 1])).toBe(false);
      expect(sees(from, [junction[0], junction[1] - 20])).toBe(false);
    }
  });

  test("nothing passes walls that cross without a common point", () => {
    const sees = day([
      [
        [50, 50],
        [150, 150],
      ],
      [
        [50, 150],
        [150, 50],
      ],
    ]);
    expect(sees([100, 60], [100, 140])).toBe(false);
    expect(sees([100, 60], [60, 100])).toBe(false);
    expect(sees([100, 60], [100, 99])).toBe(true);
  });

  test("a point in line with a wall is hidden by its end", () => {
    const sees = day([
      [
        [80, 100],
        [120, 100],
      ],
    ]);
    expect(sees([40, 100], [79, 100])).toBe(true);
    expect(sees([40, 100], [150, 100])).toBe(false);
    expect(sees([40, 100], [150, 101])).toBe(true);
    expect(sees([40, 100], [150, 99])).toBe(true);
  });

  test("a light very close to a wall lights only its side", () => {
    for (const gap of [1, 1e-3, 1e-5]) {
      const { level, lighting } = setUp({ walls: [DIVIDER], lights: [torch([100 - gap, 100])] });
      const lit = lighting.lights[0]?.lit ?? [];
      for (const y of [30, 99, 100, 101, 170]) {
        expect(level([99, y])).not.toBe("darkness");
        expect(level([100.001, y])).toBe("darkness");
        expect(pointInPolygon([99, y], lit)).toBe(true);
        expect(pointInPolygon([100.001, y], lit)).toBe(false);
      }
    }
  });

  test("nothing passes between nearly parallel walls that meet", () => {
    const sees = day([
      [
        [0, 100],
        [100, 100],
        [200, 100.0001],
      ],
      [
        [0, 100.0001],
        [200, 100],
      ],
    ]);
    for (let x = 1; x < 200; x += 7) expect(sees([60, 90], [x, 101])).toBe(false);
    expect(sees([60, 90], [190, 99.9])).toBe(true);
  });

  test("a creature or a light on a wall reaches nothing, but its token is visible", () => {
    const { look, lighting, level } = setUp({
      walls: [DIVIDER],
      ambient: "day",
      lights: [torch([100, 50])],
      zones: [
        [
          [0, 0],
          [SIZE, 0],
          [SIZE, 60],
          [0, 60],
        ],
      ],
    });
    const view = look([100, 100]);
    expect(view.sight).toEqual([]);
    expect(viewPoint([view], lighting, [90, 100])).toBeNull();
    expect(viewPoint([view], lighting, [110, 100])).toBeNull();
    expect(viewPoint([view], lighting, [100, 100])).toEqual({ level: "bright", gray: false });
    expect(level([90, 50])).toBe("darkness");
    expect(lighting.lights[0]?.lit).toEqual([]);
  });

  test("repeated points in a wall change nothing", () => {
    const sees = day([
      [
        [100, 0],
        [100, 0],
        [100, 90],
        [100, 90],
        [100, 200],
        [100, 0],
      ],
    ]);
    expect(sees([50, 90], [150, 90])).toBe(false);
    expect(sees([50, 90], [90, 90])).toBe(true);
  });
});

describe("points on a wall are never reached", () => {
  test("the end of a wall, from many positions", () => {
    const end: XY = [1400, 700];
    const obstacles = prepareObstacles({
      image: { width: 2800, height: 2800 },
      walls: [{ id: "w", points: [end, [1400, 1400]] }],
      openings: [],
    });
    const grid = { size: 70, offsetX: 0, offsetY: 0 };
    const lighting = lightScene(obstacles, { grid, ambientLight: "day", lights: [], zones: [] });
    const seen: Point[] = [];
    for (let x = 35; x < 2800; x += 35) {
      for (let y = 35; y < 2800; y += 35) {
        const view = lookFrom(
          obstacles,
          { id: "c", position: [x, y], darkvision: 0, contributes: true },
          70,
        );
        if (distance([x, y], end) > 0 && viewPoint([view], lighting, end) !== null) {
          seen.push([x, y]);
        }
      }
    }
    expect(seen).toEqual([]);
  });

  test("every end of every wall, for creatures and lights of generated maps", () => {
    for (let seed = 0; seed < 20; seed++) {
      const { scene, characters } = generateMap({ seed });
      const obstacles = prepareObstacles(scene);
      const day = lightScene(obstacles, { ...scene, ambientLight: "day", lights: [], zones: [] });
      const lit = lightScene(obstacles, { ...scene, ambientLight: "night" });
      const views = characters.map((position) =>
        lookFrom(obstacles, { id: "c", position, darkvision: 0, contributes: true }, 70),
      );
      expect(obstacles.vertices.filter((end) => viewPoint(views, day, end) !== null)).toEqual([]);
      expect(obstacles.vertices.filter((end) => lightLevelAt(lit, end) !== "darkness")).toEqual([]);
    }
  });

  test("a wall along the edge of the map", () => {
    const { look, lighting } = setUp({
      ambient: "day",
      walls: [
        [
          [0, 0],
          [SIZE, 0],
          [SIZE, SIZE],
          [0, SIZE],
          [0, 0],
        ],
      ],
    });
    for (let i = 1; i < 20; i++) {
      const view = look([i * 9.7, 200 - i * 7.3]);
      for (let along = 0; along <= SIZE; along += 7.7) {
        for (const point of [
          [along, 0],
          [SIZE, along],
          [along, SIZE],
          [0, along],
        ] as const) {
          expect(viewPoint([view], lighting, point)).toBeNull();
        }
      }
    }
  });
});
