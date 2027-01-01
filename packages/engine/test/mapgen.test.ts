import { createHash } from "node:crypto";
import { generateMap, type MapOptions } from "@lucerna/engine/mapgen";
import { parseVttScene } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import {
  cutOpenings,
  distance,
  pointInPolygon,
  pointSegmentDistance,
  segment,
  segmentIntersection,
  wallSegments,
  type Point,
} from "../src/index.ts";
import { createRandom } from "../src/mapgen/random.ts";

const seeds = Array.from({ length: 60 }, (_, seed) => seed);
const sizes: Omit<Required<MapOptions>, "seed">[] = [
  { columns: 40, rows: 28, gridSize: 70, wallSegments: 500, lights: 10 },
  { columns: 33, rows: 20, gridSize: 70, wallSegments: 170, lights: 5 },
  { columns: 24, rows: 12, gridSize: 21, wallSegments: 60, lights: 0 },
  { columns: 80, rows: 60, gridSize: 50, wallSegments: 1000, lights: 40 },
];

function segmentsOf({ walls }: { walls: { points: Point[] }[] }) {
  return walls.flatMap(wallSegments);
}

test("random numbers are the same on every platform", () => {
  const random = createRandom(1);
  expect([random.next(), random.next()]).toEqual([0.6270739405881613, 0.002735721180215478]);
});

describe("generateMap", () => {
  test("gives the same map for the same seed, on every platform", () => {
    const json = JSON.stringify(generateMap({ seed: 1 }));
    expect(JSON.stringify(generateMap({ seed: 1 }))).toBe(json);
    // Update this only when the generator changes on purpose.
    expect(createHash("sha256").update(json).digest("hex")).toBe(
      "07714b8230258272a9b2e06c4c9297708cec220c748918913a381b5fcc960e08",
    );
  });

  test("gives different maps for different seeds", () => {
    const maps = new Set(seeds.map((seed) => JSON.stringify(generateMap({ seed }))));
    expect(maps.size).toBe(seeds.length);
  });

  test("has 500 wall segments and 10 lights by default", () => {
    const { scene } = generateMap({ seed: 7 });
    expect(scene.walls.reduce((sum, { points }) => sum + points.length - 1, 0)).toBe(500);
    expect(scene.lights).toHaveLength(10);
  });

  test("has the form of a vtt-scene file", () => {
    const { scene } = generateMap({ seed: 7 });
    expect(parseVttScene(scene)).toMatchObject({ ok: true, scene });
    expect(scene).toMatchObject({
      format: "vtt-scene",
      version: 1,
      image: { width: 2800, height: 1960 },
      grid: { size: 70, offsetX: 0, offsetY: 0 },
    });
    expect(JSON.parse(JSON.stringify(scene))).toEqual(scene);
    const keys = (value: object | undefined) => Object.keys(value ?? {}).sort();
    expect(keys(scene)).toEqual([
      "format",
      "grid",
      "image",
      "lights",
      "openings",
      "version",
      "walls",
      "zones",
    ]);
    expect(keys(scene.walls[0])).toEqual(["confidence", "id", "points"]);
    expect(keys(scene.openings[0])).toEqual(["confidence", "from", "id", "state", "to", "type"]);
    expect(keys(scene.lights[0])).toEqual([
      "bright",
      "color",
      "confidence",
      "dim",
      "id",
      "position",
    ]);
    expect(keys(scene.zones[0])).toEqual(["id", "polygon", "type"]);
  });

  test.each(sizes)("gives valid maps: $columns x $rows, $wallSegments segments", (size) => {
    for (const seed of seeds) {
      const { scene, characters } = generateMap({ seed, ...size });
      const segments = segmentsOf(scene);
      // Counts only segments with a length, so it also proves that none is degenerate.
      expect(segments).toHaveLength(size.wallSegments);
      expect(segments.every((s) => distance([s.ax, s.ay], [s.bx, s.by]) > 0.5)).toBe(true);

      const all = [...scene.walls, ...scene.openings, ...scene.lights, ...scene.zones];
      expect(new Set(all.map(({ id }) => id)).size).toBe(all.length);

      const points = [
        ...scene.walls.flatMap((wall) => wall.points),
        ...scene.openings.flatMap(({ from, to }) => [from, to]),
        ...scene.lights.map(({ position }) => position),
        ...scene.zones.flatMap(({ polygon }) => polygon),
        ...characters,
      ];
      const { width, height } = scene.image;
      expect(points.every(([x, y]) => x >= 0 && y >= 0 && x <= width && y <= height)).toBe(true);

      const kinds = new Set(scene.openings.map((o) => (o.type === "door" ? o.state : o.type)));
      expect(kinds).toEqual(new Set(["open", "closed", "secret_door", "window"]));

      expect(scene.lights).toHaveLength(size.lights);
      expect(new Set(characters.map(String)).size).toBe(5);
      const pillars = scene.walls
        .map((wall) => wall.points)
        .filter((line) => line.length === 9 && line[0] === line[8]);
      for (const [x, y] of [...scene.lights.map(({ position }) => position), ...characters]) {
        const clearance = Math.min(...segments.map((s) => pointSegmentDistance(x, y, s)));
        expect(clearance).toBeGreaterThan(size.gridSize * 0.4);
        expect(pillars.some((pillar) => pointInPolygon([x, y], pillar))).toBe(false);
      }

      // Someone stands indoors and someone outdoors.
      const indoors = characters.map((c) =>
        scene.zones.some(({ polygon }) => pointInPolygon(c, polygon)),
      );
      expect(new Set(indoors).size).toBe(2);
    }
  });

  test("draws every opening on a wall, so cutting keeps the total length", () => {
    const total = (list: ReturnType<typeof segmentsOf>) =>
      list.reduce((sum, s) => sum + distance([s.ax, s.ay], [s.bx, s.by]), 0);
    for (const seed of seeds) {
      const { scene } = generateMap({ seed });
      const cut = cutOpenings(scene.walls, scene.openings);
      const openings = cut.openings.map((one) => one.segment);
      expect(total(cut.walls)).toBeLessThan(total(segmentsOf(scene)) - 69 * openings.length);
      expect(total([...cut.walls, ...openings])).toBeCloseTo(total(segmentsOf(scene)), 5);
    }
  });

  test("has walls that meet only at their vertices", () => {
    for (const seed of seeds.slice(0, 5)) {
      const segments = segmentsOf(generateMap({ seed }).scene);
      const problems = segments.filter((s, i) =>
        segments.slice(i + 1).some((t) => {
          const shared = segmentIntersection(s, t);
          if (shared === null) return false;
          if (shared.kind === "overlap") return true;
          const isEndOf = ({ ax, ay, bx, by }: typeof s) =>
            [
              [ax, ay],
              [bx, by],
            ].some(([x, y]) => x === shared.point[0] && y === shared.point[1]);
          return !isEndOf(s) || !isEndOf(t);
        }),
      );
      expect(problems).toEqual([]);
    }
  });

  test("leaves the cave open towards the yard", () => {
    const { scene } = generateMap({ seed: 3 });
    const cave = scene.zones[1]?.polygon ?? [];
    const [first, last] = [cave[0], cave.at(-1)];
    if (first === undefined || last === undefined) throw new Error("no cave");
    expect(distance(first, last)).toBeGreaterThan(70);
    expect(segmentsOf(scene)).not.toContainEqual(segment(last, first));
  });

  test("refuses what it cannot do", () => {
    const impossible: Partial<MapOptions>[] = [
      { seed: 0.5 },
      { columns: 23 },
      { rows: 11 },
      { gridSize: 19 },
      { lights: -1 },
      { wallSegments: 20 },
      { wallSegments: 100_000 },
      { lights: 10_000 },
    ];
    for (const options of impossible) {
      expect(() => generateMap({ seed: 1, ...options })).toThrow(RangeError);
    }
  });
});
