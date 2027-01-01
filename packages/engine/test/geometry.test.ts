import { describe, expect, test } from "vitest";
import {
  distance,
  EPSILON,
  orientation,
  pointInPolygon,
  pointSegmentDistance,
  raySegmentDistance,
  segment,
  segmentIntersection,
  type Point,
} from "../src/index.ts";
import { createRandom, type Random } from "../src/mapgen/random.ts";

const NEAR = EPSILON / 2;
const FAR = EPSILON * 3;

function randomPoint(random: Random, size = 2000): Point {
  return [random.next() * size, random.next() * size];
}

/** Points on a coarse grid, so that touching, collinear and degenerate cases are common. */
function gridPoint(random: Random): Point {
  return [random.integer(0, 4) * 70, random.integer(0, 4) * 70];
}

describe("orientation", () => {
  test("tells the sides of a line apart", () => {
    expect(orientation([0, 0], [10, 0], [5, 1])).toBe(1);
    expect(orientation([0, 0], [10, 0], [5, -1])).toBe(-1);
    expect(orientation([0, 0], [10, 0], [50, 0])).toBe(0);
  });

  test("uses a distance in pixels, whatever the length of the line", () => {
    for (const length of [0.01, 1, 20_000]) {
      expect(orientation([0, 0], [length, 0], [0, NEAR])).toBe(0);
      expect(orientation([0, 0], [length, 0], [0, FAR])).toBe(1);
    }
  });

  test("is 0 when the line has no direction", () => {
    expect(orientation([3, 3], [3, 3], [10, 20])).toBe(0);
  });
});

describe("pointSegmentDistance", () => {
  const s = segment([0, 0], [10, 0]);

  test("measures from the interior and from the ends", () => {
    expect(pointSegmentDistance(5, 3, s)).toBe(3);
    expect(pointSegmentDistance(-3, 4, s)).toBe(5);
    expect(pointSegmentDistance(13, -4, s)).toBe(5);
    expect(pointSegmentDistance(7, 0, s)).toBe(0);
  });

  test("treats a segment of zero length as a point", () => {
    expect(pointSegmentDistance(3, 4, segment([0, 0], [0, 0]))).toBe(5);
  });
});

describe("segmentIntersection", () => {
  const horizontal = segment([0, 0], [10, 0]);

  test.each<[string, Point, Point, Point]>([
    ["crossing", [4, -5], [4, 5], [4, 0]],
    ["T junction", [4, 0], [4, 5], [4, 0]],
    ["shared end", [10, 0], [15, 5], [10, 0]],
    ["collinear, sharing one end", [10, 0], [20, 0], [10, 0]],
    ["zero length, on the segment", [4, 0], [4, 0], [4, 0]],
    ["end just short of the segment", [4, NEAR], [4, 5], [4, NEAR]],
  ])("finds one point: %s", (_, a, b, point) => {
    expect(segmentIntersection(horizontal, segment(a, b))).toEqual({ kind: "point", point });
  });

  test.each<[string, Point, Point]>([
    ["parallel", [0, 1], [10, 1]],
    ["collinear and apart", [11, 0], [20, 0]],
    ["lines that cross outside the segments", [12, -5], [12, 5]],
    ["end short of the segment", [4, FAR], [4, 5]],
    ["zero length, beside the segment", [4, 1], [4, 1]],
  ])("finds nothing: %s", (_, a, b) => {
    expect(segmentIntersection(horizontal, segment(a, b))).toBeNull();
  });

  test.each<[string, Point, Point, number, number]>([
    ["partial", [6, 0], [20, 0], 6, 10],
    ["reversed", [20, 0], [6, 0], 6, 10],
    ["contained", [2, 0], [5, 0], 2, 5],
    ["identical", [0, 0], [10, 0], 0, 10],
  ])("finds the overlap: %s", (_, a, b, low, high) => {
    const result = segmentIntersection(horizontal, segment(a, b));
    if (result?.kind !== "overlap") throw new Error("expected an overlap");
    expect([result.from[0], result.to[0]].sort((x, y) => x - y)).toEqual([low, high]);
  });

  test.each([
    ["random", randomPoint],
    ["grid", gridPoint],
  ])("does not depend on the order or the direction (%s points)", (_, pick) => {
    const random = createRandom(1);
    const kinds = new Set<string | undefined>();
    for (let i = 0; i < 3000; i++) {
      const [a, b, c, d] = [pick(random), pick(random), pick(random), pick(random)];
      const result = segmentIntersection(segment(a, b), segment(c, d));
      kinds.add(result?.kind);
      for (const other of [
        segmentIntersection(segment(c, d), segment(a, b)),
        segmentIntersection(segment(b, a), segment(d, c)),
      ]) {
        expect(other?.kind).toBe(result?.kind);
        if (result?.kind === "point" && other?.kind === "point") {
          expect(distance(result.point, other.point)).toBeLessThan(EPSILON);
        }
        if (result?.kind === "overlap" && other?.kind === "overlap") {
          expect(distance(other.from, other.to)).toBeCloseTo(distance(result.from, result.to));
        }
      }
      if (result?.kind === "point") {
        for (const s of [segment(a, b), segment(c, d)]) {
          expect(pointSegmentDistance(...result.point, s)).toBeLessThan(EPSILON);
        }
      }
    }
    expect(kinds).toContain("point");
    expect(kinds).toContain(undefined);
    expect(kinds.has("overlap")).toBe(pick === gridPoint);
  });
});

describe("raySegmentDistance", () => {
  const wall = segment([10, -5], [10, 5]);

  test("measures to the wall in front, not behind or beside", () => {
    expect(raySegmentDistance(0, 0, 1, 0, wall)).toBe(10);
    expect(raySegmentDistance(0, 0, -1, 0, wall)).toBe(Infinity);
    expect(raySegmentDistance(0, 6, 1, 0, wall)).toBe(Infinity);
    expect(raySegmentDistance(0, 0, 0.6, 0.8, segment([0, 8], [20, 8]))).toBeCloseTo(10);
  });

  test("is blocked by the ends, and within the tolerance around them", () => {
    expect(raySegmentDistance(0, 5, 1, 0, wall)).toBe(10);
    expect(raySegmentDistance(0, 5 + NEAR, 1, 0, wall)).toBe(10);
    expect(raySegmentDistance(0, 5 + FAR, 1, 0, wall)).toBe(Infinity);
  });

  test("stops at the closest end of a wall along the ray", () => {
    expect(raySegmentDistance(0, 0, 1, 0, segment([20, 0], [10, 0]))).toBe(10);
    expect(raySegmentDistance(0, 0, 1, 0, segment([10, NEAR], [20, -NEAR]))).toBe(10);
    expect(raySegmentDistance(0, 0, -1, 0, segment([10, 0], [20, 0]))).toBe(Infinity);
    expect(raySegmentDistance(0, 1, 1, 0, segment([10, 0], [20, 0]))).toBe(Infinity);
    expect(raySegmentDistance(0, 0, 1, 0, segment([10, 0], [10, 0]))).toBe(10);
  });

  test("is 0 when the origin is on the wall", () => {
    for (const [x, y] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      expect(raySegmentDistance(10, 0, x, y, wall)).toBe(0);
    }
  });

  test("is 0 on a long diagonal wall, even for directions almost along it", () => {
    const random = createRandom(6);
    for (let i = 0; i < 5000; i++) {
      const [a, b] = [randomPoint(random, 16_000), randomPoint(random, 16_000)];
      const t = random.next();
      const origin: Point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]) + (random.next() - 0.5) * 2e-7;
      const hit = raySegmentDistance(...origin, Math.cos(angle), Math.sin(angle), segment(a, b));
      expect(hit).toBe(0);
    }
  });

  test("does not leak where walls meet", () => {
    const random = createRandom(2);
    for (let i = 0; i < 20_000; i++) {
      const origin = randomPoint(random);
      const vertex = randomPoint(random);
      const reach = distance(origin, vertex);
      if (reach < 1) continue;
      const dx = (vertex[0] - origin[0]) / reach;
      const dy = (vertex[1] - origin[1]) / reach;
      // One wall on each side of the ray, both ending at the vertex.
      const end = (side: 1 | -1): Point => {
        const across = side * (0.001 + random.next() * 500);
        const along = (random.next() - 0.5) * 500;
        return [vertex[0] + along * dx - across * dy, vertex[1] + along * dy + across * dx];
      };
      const hits = [segment(end(1), vertex), segment(vertex, end(-1))].map((s) =>
        raySegmentDistance(...origin, dx, dy, s),
      );
      expect(Math.min(...hits)).toBeLessThanOrEqual(reach + EPSILON);
    }
  });

  test("agrees with segmentIntersection", () => {
    const random = createRandom(3);
    for (let i = 0; i < 5000; i++) {
      const [origin, target] = [randomPoint(random), randomPoint(random)];
      const s = segment(randomPoint(random), randomPoint(random));
      const length = distance(origin, target);
      const dx = (target[0] - origin[0]) / length;
      const dy = (target[1] - origin[1]) / length;
      const end: Point = [origin[0] + dx * 5000, origin[1] + dy * 5000];
      const expected = segmentIntersection(segment(origin, end), s);
      const actual = raySegmentDistance(...origin, dx, dy, s);
      if (expected?.kind === "point") {
        expect(actual).toBeCloseTo(distance(origin, expected.point), 5);
      } else {
        expect(actual).toBe(Infinity);
      }
    }
  });
});

describe("pointInPolygon", () => {
  const notched: Point[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [5, 5],
    [0, 10],
  ];

  test("handles a concave polygon", () => {
    expect(pointInPolygon([2, 5], notched)).toBe(true);
    expect(pointInPolygon([5, 8], notched)).toBe(false);
    expect(pointInPolygon([-1, 0], notched)).toBe(false);
    expect(pointInPolygon([-1, 5], notched)).toBe(false);
  });

  test("counts the boundary as inside, with its tolerance", () => {
    for (const vertex of notched) expect(pointInPolygon(vertex, notched)).toBe(true);
    expect(pointInPolygon([5, 0], notched)).toBe(true);
    expect(pointInPolygon([5, -NEAR], notched)).toBe(true);
    expect(pointInPolygon([5, -FAR], notched)).toBe(false);
  });

  test("accepts a repeated last point and polygons without an area", () => {
    expect(pointInPolygon([2, 5], [...notched, [0, 0]])).toBe(true);
    expect(pointInPolygon([1, 1], [])).toBe(false);
    expect(pointInPolygon([1, 1], [[1, 1]])).toBe(true);
    expect(
      pointInPolygon(
        [5, 0],
        [
          [0, 0],
          [10, 0],
        ],
      ),
    ).toBe(true);
    expect(
      pointInPolygon(
        [5, 1],
        [
          [0, 0],
          [10, 0],
        ],
      ),
    ).toBe(false);
  });
});
