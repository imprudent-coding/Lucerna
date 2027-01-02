import { describe, expect, test } from "vitest";
import {
  playersViewSchema,
  sceneSchema,
  toPlayersView,
  type Opening,
  type Point,
  type Scene,
} from "../src/index.ts";
import { richState } from "./players-view-fixtures.ts";

type Line = Point[];

/** Only the scene changes from one test to another. */
const TABLE = richState();

const secretDoor = (from: Point, to: Point): Opening => ({
  id: "secret",
  type: "secret_door",
  from,
  to,
  state: "closed",
});
const openDoor = (from: Point, to: Point): Opening => ({
  id: "door",
  type: "door",
  from,
  to,
  state: "open",
});
const window = (from: Point, to: Point): Opening => ({ id: "window", type: "window", from, to });

function makeScene(lines: Line[], openings: Opening[], lights: Point[] = []): Scene {
  return sceneSchema.parse({
    ...TABLE.scene,
    image: { fileId: "map", width: 1000, height: 1000 },
    walls: lines.map((points, index) => ({ id: `w${index}`, points })),
    openings,
    lights: lights.map((position, index) => ({ id: `l${index}`, position, bright: 1, dim: 1 })),
    effects: [],
  });
}

function viewOf(scene: Scene) {
  const view = toPlayersView({ ...TABLE, scene });
  expect(playersViewSchema.safeParse(JSON.parse(JSON.stringify(view))).error).toBeUndefined();
  if (view.stage !== "table" || !view.scene) throw new Error("The view has no scene");
  return view.scene;
}
const wallsOf = (scene: Scene) => viewOf(scene).walls.map(({ points }) => points);

// The rules of the engine on openings, written again in the simplest form. The engine cannot be
// imported here. A sight line is a segment between two points.

interface Map {
  walls: { points: readonly Point[] }[];
  openings: { type: string; state?: string; from: Point; to: Point }[];
}

const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Where the segments cross, or null. Ends on the other segment count. */
function crossing(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [sideC, sideD] = [cross(a, b, c), cross(a, b, d)];
  const [sideA, sideB] = [cross(c, d, a), cross(c, d, b)];
  if (sideC * sideD > 0 || sideA * sideB > 0 || sideC === sideD) return null;
  const t = sideC / (sideC - sideD);
  return [c[0] + t * (d[0] - c[0]), c[1] + t * (d[1] - c[1])];
}

function closestOn(point: Point, from: Point, to: Point): Point {
  const [x, y] = [to[0] - from[0], to[1] - from[1]];
  const along = ((point[0] - from[0]) * x + (point[1] - from[1]) * y) / (x * x + y * y);
  const t = Math.min(1, Math.max(0, along));
  return [from[0] + t * x, from[1] + t * y];
}
const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const piecesOf = ({ walls }: Map) =>
  walls.flatMap(({ points }) =>
    points.slice(1).map((point, index): [Point, Point] => [points[index] ?? point, point]),
  );

/** An end within 2 pixels of the walls moves to the closest vertex, or else onto the closest wall. */
function snap(end: Point, map: Map): Point {
  const closest = (points: Point[]) =>
    points
      .filter((point) => apart(point, end) <= 2)
      .sort((a, b) => apart(a, end) - apart(b, end))[0];
  const pieces = piecesOf(map);
  return closest(pieces.flat()) ?? closest(pieces.map((piece) => closestOn(end, ...piece))) ?? end;
}

/** Answers for any sight line on this map. */
function makeIsBlocked(map: Map): (a: Point, b: Point) => boolean {
  const passable = map.openings.filter(({ type, state }) => type === "window" || state === "open");
  const solid = map.openings
    .filter((opening) => !passable.includes(opening))
    .map(({ from, to }): [Point, Point] => [snap(from, map), snap(to, map)]);
  const pieces = piecesOf(map);
  return (a, b) =>
    solid.some((door) => crossing(a, b, ...door)) ||
    pieces.some((piece) => {
      const point = crossing(a, b, ...piece);
      // The opening takes the place of the wall within 2 pixels of it.
      return (
        point && !passable.some(({ from, to }) => apart(point, closestOn(point, from, to)) <= 2)
      );
    });
}
const isBlocked = (map: Map, a: Point, b: Point) => makeIsBlocked(map)(a, b);

/** The sight line and its copies up to 3 pixels to the sides. */
function bundle(a: Point, b: Point): [Point, Point][] {
  const length = apart(a, b);
  const [x, y] = [(a[1] - b[1]) / length, (b[0] - a[0]) / length];
  return [0, -3, -2, -1, -0.5, 0.5, 1, 2, 3].map((by) => [
    [a[0] + by * x, a[1] + by * y],
    [b[0] + by * x, b[1] + by * y],
  ]);
}

/**
 * Compares the view with the whole scene. Walls can move by 2 pixels, so a line counts only if its
 * neighbours have the same answer.
 */
function expectSameSight(scene: Scene, lines: [Point, Point][]): number {
  const view = viewOf(scene);
  const [isBlockedForGm, isBlockedForPlayers] = [makeIsBlocked(scene), makeIsBlocked(view)];
  const pieces = piecesOf(scene);
  const isClear = (end: Point) => pieces.every((piece) => apart(end, closestOn(end, ...piece)) > 6);
  let counted = 0;
  for (const [a, b] of lines) {
    if (!isClear(a) || !isClear(b)) continue;
    const blocked = isBlockedForGm(a, b);
    if (bundle(a, b).some((line) => isBlockedForGm(...line) !== blocked)) continue;
    counted++;
    if (isBlockedForPlayers(a, b) === blocked) continue;
    const where = JSON.stringify([a, b, scene.walls, scene.openings]);
    expect.fail(`${where} -> ${JSON.stringify(view)}: blocked should be ${blocked}`);
  }
  return counted;
}

/** Numbers from 0 to 1 that are the same at each run. */
function makeRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

describe("a secret door over a crack", () => {
  const cracked: Line[] = [[[100, 300], [270, 300]], [[271.5, 300], [500, 300]]]; // prettier-ignore
  const sight: [Point, Point] = [[270.75, 250], [270.75, 350]]; // prettier-ignore

  test.each<[string, Point, Point]>([
    ["on the line of the walls", [250, 300], [300, 300]],
    ["beside them", [250, 301], [300, 301]],
    ["across them", [250, 299], [300, 301]],
    ["that ends at the crack", [250, 300], [271, 300]],
  ])("%s closes it, and looks like one wall", (_, from, to) => {
    const scene = makeScene(cracked, [secretDoor(from, to)]);
    expect(isBlocked(scene, ...sight)).toBe(true);
    expect(isBlocked(viewOf(scene), ...sight)).toBe(true);
    expect(wallsOf(scene)).toEqual([[[100, 300], [500, 300]]]); // prettier-ignore
  });

  test("the crack stays without a secret door, as the GM sees it", () => {
    const scene = makeScene(cracked, []);
    expect(isBlocked(scene, ...sight)).toBe(false);
    expect(isBlocked(viewOf(scene), ...sight)).toBe(false);
  });

  test("on slanted walls too", () => {
    const walls: Line[] = [[[100, 100], [270, 185]], [[271, 186], [500, 300]]]; // prettier-ignore
    const scene = makeScene(walls, [secretDoor([250, 176], [300, 199])]);
    expect(wallsOf(scene)).toEqual([[[100, 100], [500, 300]]]); // prettier-ignore
  });

  test("where it almost touches another wall", () => {
    const walls: Line[] = [[[100, 100], [140, 400]], [[300, 100], [300, 400]]]; // prettier-ignore
    const scene = makeScene(walls, [secretDoor([122, 250], [298, 250])]);
    const [, piece] = wallsOf(scene);
    // It reaches both walls, and its ends are still on whole pixels.
    expect(piece?.flat().every(Number.isInteger)).toBe(true);
    for (const wall of walls) {
      const [from, to] = wall;
      expect(piece && from && to && crossing(...piece, from, to)).toBeTruthy();
    }
  });
});

describe("walls drawn in parts", () => {
  const round = (value: number, decimals: number) => Number(value.toFixed(decimals));

  test.each([0, 2])(
    "with %i decimals, a slanted gap with a secret door is one wall",
    (decimals) => {
      const random = makeRandom(7);
      let joined = 0;
      for (let run = 0; run < 1_000; run++) {
        const angle = random() * Math.PI;
        const at = (t: number): Point => [
          round(500 + t * Math.cos(angle), decimals),
          round(500 + t * Math.sin(angle), decimals),
        ];
        const walls: Line[] = [[at(-300), at(-40)], [at(20), at(250)]]; // prettier-ignore
        const view = wallsOf(makeScene(walls, [secretDoor(at(-40), at(20))]));
        const whole = wallsOf(makeScene([[at(-300), at(250)]], []));
        if (JSON.stringify(view) === JSON.stringify(whole)) joined++;
      }
      expect(joined).toBe(1_000);
    },
  );

  const bent: Line = [[100, 100], [200, 151], [300, 200]]; // prettier-ignore
  const straight = [
    [
      [100, 100],
      [300, 200],
    ],
  ];

  test("become one without any secret door, and without moving by more than 2 pixels", () => {
    expect(wallsOf(makeScene([bent], []))).toEqual(straight);
    expect(wallsOf(makeScene([[[100, 100], [200, 154], [300, 200]]], []))).toHaveLength(2); // prettier-ignore
  });

  test("do not drift when many small bends add up", () => {
    const arc = Array.from({ length: 91 }, (_, degrees): Point => {
      const angle = (degrees * Math.PI) / 180;
      return [Math.round(400 * Math.cos(angle)), Math.round(400 * Math.sin(angle))];
    });
    const walls = wallsOf(makeScene([arc], []));
    expect(walls.length).toBeLessThan(40);
    for (const point of arc) {
      const gaps = walls.map((wall) => apart(point, closestOn(point, ...wall)));
      expect(Math.min(...gaps)).toBeLessThanOrEqual(2);
    }
  });

  test.each<[string, Line[], Opening[], Point[]]>([
    ["another wall would come off", [bent, [[200, 151], [200, 400]]], [], []], // prettier-ignore
    ["a light would change side", [bent], [], [[200, 150.5]]],
    ["a door would come off", [bent], [openDoor([180, 142.7], [198, 152.7])], []],
  ])("stay apart when %s", (_, lines, openings, lights) => {
    const pieces = wallsOf(makeScene(lines, openings, lights));
    expect(pieces).toContainEqual([[100, 100], [200, 151]]); // prettier-ignore
    expect(pieces).toContainEqual([[200, 151], [300, 200]]); // prettier-ignore
  });
});

describe("a door or a window that overlaps a secret door", () => {
  const wall: Line = [[100, 300], [500, 300]]; // prettier-ignore

  test.each<[string, Opening, Point, Point, [Point, Point][]]>([
    ["partly", openDoor([200, 300], [260, 300]), [240, 300], [300, 300], [[[200, 300], [240, 300]]]], // prettier-ignore
    ["backwards", openDoor([260, 300], [200, 300]), [240, 300], [300, 300], [[[240, 300], [200, 300]]]], // prettier-ignore
    ["in the middle", window([200, 301], [300, 301]), [240, 299], [260, 299], [[[200, 301], [240, 301]], [[260, 301], [300, 301]]]], // prettier-ignore
    ["on a slanted line", window([200, 300], [300, 301]), [240, 298], [260, 298], [[[200, 300], [240, 300]], [[260, 301], [300, 301]]]], // prettier-ignore
    ["between whole pixels", openDoor([200, 300], [300, 300]), [150, 300], [260.37, 300], [[[260, 300], [300, 300]]]], // prettier-ignore
    ["entirely", window([200, 300], [240, 300]), [190, 300], [260, 300], []],
    ["but for a sliver", openDoor([238, 300], [300, 300]), [240, 300], [300, 300], []], // prettier-ignore
    ["by less than the tolerance", openDoor([200, 300], [241, 300]), [240, 300], [300, 300], [[[200, 300], [240, 300]]]], // prettier-ignore
  ])("%s is shown only beside it", (_, opening, from, to, expected) => {
    const scene = makeScene([wall], [opening, secretDoor(from, to)]);
    const view = viewOf(scene);
    expect(view.openings.map((visible) => [visible.from, visible.to])).toEqual(expected);
    for (let x = 105; x < 500; x += 10) {
      const sight: [Point, Point] = [[x, 250], [x, 350]]; // prettier-ignore
      expect(isBlocked(view, ...sight), String(x)).toBe(isBlocked(scene, ...sight));
    }
  });

  test("one that only crosses it is unchanged", () => {
    const scene = makeScene([wall], [openDoor([250, 270], [250, 330]), secretDoor([200, 300], [300, 300])]); // prettier-ignore
    expect(viewOf(scene).openings).toMatchObject([{ from: [250, 270], to: [250, 330] }]);
  });
});

test("players see through nothing that stops the GM's sight, and the other way round", () => {
  let counted = 0;
  for (let seed = 0; seed < 600; seed++) {
    const random = makeRandom(seed);
    const between = (min: number, max: number) => min + random() * (max - min);
    const angle = random() < 0.3 ? 0 : between(0, Math.PI);
    const decimals = random() < 0.5 ? 0 : 2;
    /** A point of the main line, off it by at most `off`. */
    const at = (along: number, off = 0): Point => {
      const across = between(-off, off);
      const x = 500 + along * Math.cos(angle) - across * Math.sin(angle);
      const y = 500 + along * Math.sin(angle) + across * Math.cos(angle);
      return [Number(x.toFixed(decimals)), Number(y.toFixed(decimals))];
    };

    // A wall with a crack or a gap, a wall that crosses it, and one that starts from it.
    const start = between(-60, 0);
    const end = start + (random() < 0.5 ? between(0, 2) : between(10, 60));
    const lines: Line[] = [
      [at(-300), at(-150), at(start)],
      [at(end), at(300)],
      [at(between(-250, 250), 200), at(between(-250, 250), 200)],
      [at(-150), at(between(-250, -100), 200)],
    ];
    const doorStart = start - (random() < 0.5 ? 0 : between(0, 40));
    const doorEnd = end + (random() < 0.5 ? 0 : between(0, 40));
    const openings = [secretDoor(at(doorStart, 1), at(doorEnd + 5, 1))];
    if (random() < 0.5) {
      const from = between(-120, 120);
      openings.push(openDoor(at(from, 0.5), at(from + between(15, 60), 0.5)));
    }
    const distinct = lines.filter(([a, b]) => a && b && apart(a, b) > 3);

    const sights = Array.from({ length: 40 }, (): [Point, Point] => [
      at(between(-200, 200), 100),
      at(between(-200, 200), 100),
    ]).filter(([a, b]) => apart(a, b) > 10);
    const middle = (start + end) / 2;
    for (const along of [middle, doorStart + 6, doorEnd - 2]) {
      const [x, y] = [-Math.sin(angle) * 30, Math.cos(angle) * 30];
      const [cx, cy] = [500 + along * Math.cos(angle), 500 + along * Math.sin(angle)];
      sights.push([[cx + x, cy + y], [cx - x, cy - y]]); // prettier-ignore
    }
    counted += expectSameSight(makeScene(distinct, openings), sights);
  }
  expect(counted).toBeGreaterThan(8_000);
});
