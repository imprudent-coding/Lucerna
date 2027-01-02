import { describe, expect, test } from "vitest";
import {
  cutOpenings,
  distance,
  EPSILON,
  OPENING_TOLERANCE,
  raySegmentDistance,
  type Point,
  type Segment,
} from "../src/index.ts";
import { createRandom } from "../src/mapgen/random.ts";

const wall = (...points: Point[]) => ({ points });
const opening = (from: Point, to: Point, id = "o1") => ({ id, from, to });
const s = (ax: number, ay: number, bx: number, by: number): Segment => ({ ax, ay, bx, by });
const straight = wall([0, 0], [100, 0]);

const lengthOf = ({ ax, ay, bx, by }: Segment) => distance([ax, ay], [bx, by]);
const total = (segments: Segment[]) => segments.reduce((sum, one) => sum + lengthOf(one), 0);

describe("cutOpenings", () => {
  test("replaces the stretch under an opening and keeps its id", () => {
    expect(cutOpenings([straight], [opening([30, 0], [50, 0], "door")])).toEqual({
      walls: [s(0, 0, 30, 0), s(50, 0, 100, 0)],
      openings: [{ id: "door", segment: s(30, 0, 50, 0) }],
      work: expect.any(Number) as number,
    });
  });

  test("leaves walls without openings as they are, minus zero-length pieces", () => {
    const walls = [wall([0, 0], [0, 0], [10, 0], [10, 0], [10, 10]), wall([5, 5]), wall()];
    expect(cutOpenings(walls, [])).toEqual({
      walls: [s(0, 0, 10, 0), s(10, 0, 10, 10)],
      openings: [],
      work: expect.any(Number) as number,
    });
  });

  test.each<[string, Point[], Point, Point, Segment[]]>([
    [
      "reversed opening",
      [
        [0, 0],
        [100, 0],
      ],
      [50, 0],
      [30, 0],
      [s(0, 0, 30, 0), s(50, 0, 100, 0)],
    ],
    [
      "reversed wall",
      [
        [100, 0],
        [0, 0],
      ],
      [30, 0],
      [50, 0],
      [s(100, 0, 50, 0), s(30, 0, 0, 0)],
    ],
    [
      "start of a wall",
      [
        [0, 0],
        [100, 0],
      ],
      [0, 0],
      [20, 0],
      [s(20, 0, 100, 0)],
    ],
    [
      "end of a wall",
      [
        [0, 0],
        [100, 0],
      ],
      [80, 0],
      [100, 0],
      [s(0, 0, 80, 0)],
    ],
    [
      "whole segment",
      [
        [0, 0],
        [100, 0],
      ],
      [0, 0],
      [100, 0],
      [],
    ],
    [
      "whole segment inside a polyline",
      [
        [0, 0],
        [30, 0],
        [50, 0],
        [100, 0],
      ],
      [30, 0],
      [50, 0],
      [s(0, 0, 30, 0), s(50, 0, 100, 0)],
    ],
    [
      "across collinear vertices",
      [
        [0, 0],
        [40, 0],
        [45, 0],
        [100, 0],
      ],
      [30, 0],
      [50, 0],
      [s(0, 0, 30, 0), s(50, 0, 100, 0)],
    ],
    [
      "beside a corner",
      [
        [0, 0],
        [100, 0],
        [100, 100],
      ],
      [80, 0],
      [100, 0],
      [s(0, 0, 80, 0), s(100, 0, 100, 100)],
    ],
  ])("cuts: %s", (_, points, from, to, expected) => {
    const result = cutOpenings([wall(...points)], [opening(from, to)]);
    expect(result.walls).toEqual(expected);
    expect(result.openings).toEqual([{ id: "o1", segment: s(...from, ...to) }]);
  });

  test("moves an opening drawn slightly off the wall onto it", () => {
    const result = cutOpenings([straight], [opening([30, 2], [50, -OPENING_TOLERANCE])]);
    expect(result).toEqual({
      walls: [s(0, 0, 30, 0), s(50, 0, 100, 0)],
      openings: [{ id: "o1", segment: s(30, 0, 50, 0) }],
      work: expect.any(Number) as number,
    });
  });

  test("moves an end that almost reaches a corner, or passes it, to the corner", () => {
    for (const x of [98, 102]) {
      const result = cutOpenings([straight, wall([100, 0], [100, 50])], [opening([60, 0], [x, 0])]);
      expect(result.walls).toEqual([s(0, 0, 60, 0), s(100, 0, 100, 50)]);
      expect(result.openings[0]?.segment).toEqual(s(60, 0, 100, 0));
    }
  });

  test("closes a gap left in the walls for the opening", () => {
    const walls = [wall([0, 0], [40, 0]), wall([60, 0], [100, 0])];
    const result = cutOpenings(walls, [opening([39, 1], [61, 1])]);
    expect(result.walls).toEqual([s(0, 0, 40, 0), s(60, 0, 100, 0)]);
    expect(result.openings[0]?.segment).toEqual(s(40, 0, 60, 0));
  });

  test("does not cut walls that the opening does not lie along", () => {
    const beside = opening([30, 5], [50, 5]);
    const across = opening([50, -20], [50, 20]);
    const beyond = opening([120, 0], [150, 0]);
    for (const one of [beside, across, beyond]) {
      const result = cutOpenings([straight], [one]);
      expect(result.walls).toEqual([s(0, 0, 100, 0)]);
      expect(result.openings[0]?.segment).toEqual(s(...one.from, ...one.to));
    }
  });

  test("leaves the far side of a real corner", () => {
    const result = cutOpenings([wall([0, 0], [50, 0], [50, 50])], [opening([30, 0], [50, 20])]);
    expect(result.walls).toEqual([s(0, 0, 50, 0), s(50, 0, 50, 50)]);
  });

  test("cuts several openings in one wall, in any order", () => {
    const far = opening([70, 0], [80, 0], "far");
    const near = opening([20, 0], [30, 0], "near");
    const result = cutOpenings([straight], [far, near]);
    expect(result.walls).toEqual([s(0, 0, 20, 0), s(30, 0, 70, 0), s(80, 0, 100, 0)]);
    expect(result.openings.map(({ id }) => id)).toEqual(["far", "near"]);
  });

  test("handles openings that share an end, overlap or contain each other", () => {
    const pairs: [Point, Point, Point, Point][] = [
      [
        [20, 0],
        [40, 0],
        [40, 0],
        [60, 0],
      ],
      [
        [20, 0],
        [50, 0],
        [30, 0],
        [60, 0],
      ],
      [
        [20, 0],
        [60, 0],
        [30, 0],
        [40, 0],
      ],
    ];
    for (const [a, b, c, d] of pairs) {
      const result = cutOpenings([straight], [opening(a, b, "a"), opening(c, d, "b")]);
      expect(result.walls).toEqual([s(0, 0, 20, 0), s(60, 0, 100, 0)]);
    }
  });

  test("cuts every one of several overlapping walls", () => {
    const walls = [straight, straight, wall([100, 0], [45, 0]), wall([10, 0], [45, 0])];
    const result = cutOpenings(walls, [opening([40, 0], [50, 0])]);
    for (const { ax, bx } of result.walls) {
      expect(Math.max(ax, bx) <= 40 || Math.min(ax, bx) >= 50).toBe(true);
    }
    expect(result.walls).toHaveLength(6);
  });

  test("joins a second wall slightly off the first without bending it", () => {
    const result = cutOpenings([straight, wall([0, 1], [100, 1])], [opening([40, 0], [60, 0])]);
    expect(result.walls).toEqual([
      s(0, 0, 40, 0),
      s(60, 0, 100, 0),
      s(0, 1, 40, 1),
      s(60, 1, 100, 1),
      s(40, 1, 40, 0),
      s(60, 1, 60, 0),
    ]);
  });

  test("joins a corner to an opening that passes beside it", () => {
    const room = wall([0, 0], [100, 0], [100, 100], [0, 100], [0, 0]);
    const result = cutOpenings([room], [opening([50, 0], [103.5, -1.9])]);
    const pieces = [...result.walls, ...result.openings.map((one) => one.segment)];
    const reach = Math.hypot(90, 6);
    const hits = pieces.map((one) => raySegmentDistance(10, 5, 90 / reach, -6 / reach, one));
    expect(Math.min(...hits)).toBeLessThan(100);
    // The corner is still attached to the wall below it and now also to the opening.
    const atCorner = result.walls.filter(
      ({ ax, ay, bx, by }) => (ax === 100 && ay === 0) || (bx === 100 && by === 0),
    );
    expect(atCorner).toHaveLength(2);
  });

  test.each<[string, Point[], Point]>([
    [
      "ends on a vertex of a bent wall",
      [
        [0, 0],
        [50, 1.8],
        [100, 0],
      ],
      [50, 1.8],
    ],
    [
      "ends in the middle of a wall",
      [
        [0, 1.8],
        [100, 1.8],
      ],
      [50, 1.8],
    ],
    [
      "passes the wall but not the opening",
      [
        [0, 1.8],
        [100, 1.8],
      ],
      [50, 1],
    ],
  ])("joins a divider to the opening when it %s", (_, points, end) => {
    const walls = [wall(...points), wall(end, [50, 100]), straight];
    const result = cutOpenings(walls, [opening([20, 0], [80, 0])]);
    expect(result.walls).toContainEqual(s(50, 1.8, 50, 0));
  });

  test("keeps an opening shorter than the tolerance", () => {
    const result = cutOpenings([straight], [opening([0, 0], [2, 0])]);
    expect(result.openings[0]?.segment).toEqual(s(0, 0, 2, 0));
    expect(result.walls).toEqual([s(2, 0, 100, 0)]);
  });

  test("keeps the total length and leaves no gap, at any angle", () => {
    const random = createRandom(4);
    for (let i = 0; i < 500; i++) {
      const start: Point = [random.next() * 2000, random.next() * 2000];
      const angle = random.next() * 2 * Math.PI;
      const at = (along: number): Point => [
        start[0] + along * Math.cos(angle),
        start[1] + along * Math.sin(angle),
      ];
      // A straight wall 400 pixels long with random vertices, and two openings apart.
      const vertices = [random.next() * 400, random.next() * 400].sort((a, b) => a - b);
      const points = [0, ...vertices, 400].map(at);
      const a = 10 + random.next() * 80;
      const b = 210 + random.next() * 80;
      const openings = [
        opening(at(a), at(a + 10 + random.next() * 80), "a"),
        opening(at(b + 10 + random.next() * 80), at(b), "b"),
      ];
      const result = cutOpenings([wall(...points)], openings);

      const pieces = [...result.walls, ...result.openings.map((one) => one.segment)];
      expect(total(pieces)).toBeCloseTo(400, 5);
      for (const { segment: o } of result.openings) {
        for (const end of [
          [o.ax, o.ay],
          [o.bx, o.by],
        ] as const) {
          const gap = Math.min(
            ...result.walls.flatMap((w) => [
              distance(end, [w.ax, w.ay]),
              distance(end, [w.bx, w.by]),
            ]),
          );
          expect(gap).toBeLessThanOrEqual(EPSILON);
        }
      }
    }
  });

  test("blocks every ray that the walls blocked, even with imprecise input", () => {
    const random = createRandom(5);
    const jitter = (size: number) => (random.next() - 0.5) * 2 * size;
    for (let i = 0; i < 300; i++) {
      const walls = [
        wall([0, 0], [random.integer(50, 350), 0], [400, 0]),
        wall([0, jitter(1)], [400, jitter(1)]),
      ];
      const x = random.integer(20, 250);
      const width = random.integer(20, 100);
      const openings = [opening([x, jitter(1.5)], [x + width, jitter(1.5)])];
      const result = cutOpenings(walls, openings);
      const pieces = [...result.walls, ...result.openings.map((one) => one.segment)];
      const { ax, bx } = pieces.at(-1) ?? s(0, 0, 0, 0);

      for (const target of [ax, bx, random.integer(20, 380)]) {
        const origin: Point = [target + jitter(200), 100];
        const reach = distance(origin, [target, 0]);
        const dx = (target - origin[0]) / reach;
        const dy = -origin[1] / reach;
        const hit = Math.min(...pieces.map((one) => raySegmentDistance(...origin, dx, dy, one)));
        expect(hit).toBeLessThan(reach + 20);
      }
    }
  });

  test("never opens a closed room, wherever the openings are drawn", () => {
    const random = createRandom(7);
    const between = (min: number, max: number) => min + random.next() * (max - min);
    const size = 200;
    let cutRooms = 0;
    for (let i = 0; i < 4000; i++) {
      // A square with its sides slightly bent, turned by any angle, and with a divider.
      const angle = between(0, 2 * Math.PI);
      const turn = ([x, y]: Point): Point => [
        x * Math.cos(angle) - y * Math.sin(angle),
        x * Math.sin(angle) + y * Math.cos(angle),
      ];
      const bend = (): number => (random.next() < 0.5 ? 0 : between(-2, 2));
      const middle: Point = [between(20, 180), bend()];
      const corners: Point[] = [
        [0, 0],
        middle,
        [size, 0],
        [size + bend(), 90],
        [size, size],
        [0, size],
        [0, 0],
      ];
      const walls = [wall(...corners.map(turn)), wall(turn(middle), turn([middle[0], 60]))];

      // Openings near the top side: tiny, overshooting either end, or anywhere along it.
      const openings = Array.from({ length: random.integer(1, 3) }, (_, n) => {
        const width = random.next() < 0.4 ? between(0.1, 8) : between(8, 230);
        const start = [between(-8, 8), size - width + between(-8, 8), between(-10, size)][
          random.integer(0, 2)
        ] as number;
        const from = turn([start, between(-4, 4)]);
        const to = turn([start + width, between(-4, 4)]);
        return random.next() < 0.5 ? opening(from, to, `o${n}`) : opening(to, from, `o${n}`);
      });

      const result = cutOpenings(walls, openings);
      if (result.walls.length !== 7) cutRooms++;
      const pieces = [...result.walls, ...result.openings.map((one) => one.segment)];

      // Aim at every end, where a gap would be, and beside it.
      const origin = turn([between(20, 180), between(70, 180)]);
      const escaped = pieces
        .flatMap(({ ax, ay, bx, by }): Point[] => [
          [ax, ay],
          [bx, by],
        ])
        .flatMap(([x, y]) =>
          [0, 1e-5, -1e-5, 0.01, -0.01, between(-3, 3)].map((offset): Point => [
            x + offset,
            y - offset,
          ]),
        )
        .filter((target) => {
          const reach = distance(origin, target);
          const dx = (target[0] - origin[0]) / reach;
          const dy = (target[1] - origin[1]) / reach;
          return pieces.every((one) => raySegmentDistance(...origin, dx, dy, one) === Infinity);
        });
      expect(escaped).toEqual([]);
    }
    expect(cutRooms).toBeGreaterThan(1000);
  });
});
