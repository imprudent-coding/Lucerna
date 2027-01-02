import { generateMap } from "@lucerna/engine/mapgen";
import type { AmbientLight, Opening, Point, VttScene } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  lightScene,
  lookFrom,
  prepareObstacles,
  viewPoint,
  type LightLevel,
} from "../src/index.ts";
import { createRandom, type Random } from "../src/mapgen/random.ts";

// An independent check by brute force. Nothing here uses the geometry of the engine.

/** In doubt when something is closer than this to changing the answer, in pixels. */
const MARGIN = 0.01;
/** The polygons stand for circles with an error of 0.1 pixels. */
const POLYGON_MARGIN = 0.15;

type Answer = "blocked" | "clear" | "doubt";
type Wall = [a: Point, b: Point];

const side = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function gap(p: Point, [a, b]: Wall): number {
  const length = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const along = (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, along / length));
  return Math.hypot(a[0] + t * (b[0] - a[0]) - p[0], a[1] + t * (b[1] - a[1]) - p[1]);
}

/** How far apart the rectangles around two segments are, along one axis. */
function apart([a, b]: Wall, [p, q]: Wall): number {
  const along = (axis: 0 | 1) =>
    Math.max(
      Math.min(a[axis], b[axis]) - Math.max(p[axis], q[axis]),
      Math.min(p[axis], q[axis]) - Math.max(a[axis], b[axis]),
    );
  return Math.max(along(0), along(1));
}

function crosses(wall: Wall, ray: Wall): boolean {
  const [a, b] = wall;
  const [p, q] = ray;
  return (
    side(p, q, a) * side(p, q, b) <= 0 &&
    side(a, b, p) * side(a, b, q) <= 0 &&
    // Two segments on the same line can still be apart.
    apart(wall, ray) <= 0
  );
}

class Oracle {
  readonly #walls: Wall[];
  readonly #closed: Wall[];
  readonly #open: Wall[];

  constructor(scene: VttScene) {
    this.#walls = scene.walls.flatMap(({ points }) =>
      points.slice(1).map((b, i): Wall => [points[i] ?? b, b]),
    );
    const isOpen = (o: Opening) => o.type === "window" || (o.type === "door" && o.state === "open");
    const line = ({ from, to }: Opening): Wall => [from, to];
    this.#open = scene.openings.filter(isOpen).map(line);
    this.#closed = scene.openings.filter((o) => !isOpen(o)).map(line);
  }

  between(from: Point, to: Point): Answer {
    let answer: Answer = "clear";
    const ray: Wall = [from, to];
    for (const wall of [...this.#walls, ...this.#closed]) {
      const [a, b] = wall;
      if (apart(wall, ray) > MARGIN) continue;
      if (crosses(wall, ray)) {
        const [first, second] = [side(from, to, a), side(from, to, b)];
        const t = first === second ? 0 : first / (first - second);
        const at: Point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        const open = this.#open.find((opening) => gap(at, opening) < MARGIN);
        if (open === undefined) return "blocked";
        if (Math.min(...open.map((end) => gap(at, [end, end]))) < MARGIN) answer = "doubt";
      } else if (Math.min(gap(a, ray), gap(b, ray), gap(from, wall), gap(to, wall)) < MARGIN) {
        answer = "doubt";
      }
    }
    return answer;
  }
}

/** Even-odd rule. */
function isInside([x, y]: Point, polygon: readonly (readonly [number, number])[]): boolean {
  let inside = false;
  for (const [i, [ax, ay]] of polygon.entries()) {
    const [bx, by] = polygon.at(i - 1) ?? [0, 0];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
  }
  return inside;
}

function gapToBoundary(p: Point, polygon: readonly (readonly [number, number])[]): number {
  let smallest = Infinity;
  for (const [i, [x, y]] of polygon.entries()) {
    const [px, py] = polygon.at(i - 1) ?? [0, 0];
    const closest = gap(p, [
      [px, py],
      [x, y],
    ]);
    smallest = Math.min(smallest, closest);
  }
  return smallest;
}

const brightest = (levels: LightLevel[]): LightLevel =>
  (["bright", "dim"] as const).find((level) => levels.includes(level)) ?? "darkness";

/** Points anywhere, points close by, and points just beyond a vertex, where a leak would be. */
function targetsFrom(origin: Point, scene: VttScene, count: number, random: Random): Point[] {
  const vertices = scene.walls.flatMap(({ points }) => points);
  const { width, height } = scene.image;
  return Array.from({ length: count }, (_, i): Point => {
    const vertex = vertices[random.integer(0, vertices.length - 1)];
    if (i % 4 === 0 || vertex === undefined) return [random.next() * width, random.next() * height];
    const nearby = () => (random.next() - 0.5) * 8 * scene.grid.size;
    if (i % 4 === 1) return [origin[0] + nearby(), origin[1] + nearby()];
    const beyond = 1 + random.next() * 0.1;
    return [
      origin[0] + (vertex[0] - origin[0]) * beyond,
      origin[1] + (vertex[1] - origin[1]) * beyond,
    ];
  }).filter(
    // The origin itself is left out: a creature's own token is visible by rule, even on a wall.
    ([x, y]) =>
      x >= 0 && y >= 0 && x <= width && y <= height && (x !== origin[0] || y !== origin[1]),
  );
}

/** Compares everything the engine says with the oracle, and returns how many answers were sure. */
function check(
  scene: VttScene,
  ambient: AmbientLight,
  origins: readonly Point[],
  targetCount: number,
  random: Random,
) {
  const oracle = new Oracle(scene);
  const obstacles = prepareObstacles(scene);
  const lighting = lightScene(obstacles, { ...scene, ambientLight: ambient });
  const gridSize = scene.grid.size;
  // Where daylight enters is checked in daylight.test.ts, and here what each of its sources lights.
  const sourcesOfAll = lighting.lights.map(({ light }) => light);
  const betweenLight = (light: (typeof sourcesOfAll)[number], to: Point): Answer => {
    const { position: from } = light;
    if (!("inwards" in light)) return oracle.between(from, to);
    const ahead = (to[0] - from[0]) * light.inwards[0] + (to[1] - from[1]) * light.inwards[1];
    if (Math.abs(ahead) < 2 * MARGIN) return "doubt";
    return ahead < 0 ? "blocked" : oracle.between(from, to);
  };
  const count = { blocked: 0, clear: 0, doubt: 0, polygon: 0 };
  const problems: string[] = [];

  const compare = (what: string, expected: Answer, actual: boolean) => {
    count[expected]++;
    if ((expected === "blocked" && actual) || (expected === "clear" && !actual)) {
      problems.push(`${what}: expected ${expected}`);
    }
  };
  const comparePolygon = (what: string, polygon: readonly (readonly [number, number])[]) => {
    return (to: Point, expected: boolean) => {
      if (isInside(to, polygon) === expected) count.polygon++;
      else if (gapToBoundary(to, polygon) > POLYGON_MARGIN) {
        problems.push(`${what} to ${to.join()}: polygon, expected ${expected}`);
      }
    };
  };
  // A leak through a corner would be a spike too thin for the targets: its tip is a vertex.
  const checkVertices = (
    what: string,
    from: Point,
    polygon: readonly (readonly [number, number])[],
    between = (to: Point) => oracle.between(from, to),
  ) => {
    for (const [x, y] of polygon) {
      const d = Math.hypot(x - from[0], y - from[1]);
      if (d <= MARGIN) continue;
      const t = 1 - MARGIN / d;
      const before: Point = [from[0] + t * (x - from[0]), from[1] + t * (y - from[1])];
      if (between(before) === "blocked") problems.push(`${what}: spike to ${x},${y}`);
    }
  };
  const full = lightScene(obstacles, { ...scene, lights: [], zones: [], ambientLight: "day" });

  for (const position of origins) {
    const darkvision = random.integer(0, 12);
    const creature = { id: "c", position, darkvision, contributes: true };
    const view = lookFrom(obstacles, creature, gridSize);
    checkVertices("sight", position, view.sight);
    const inSight = comparePolygon(`sight from ${position.join()}`, view.sight);
    const inDarkvision = comparePolygon(`darkvision from ${position.join()}`, view.darkvision);
    for (const to of targetsFrom(position, scene, targetCount, random)) {
      const what = `${position.join()} to ${to.join()}`;
      const sight = oracle.between(position, to);
      compare(what, sight, viewPoint([view], full, to) !== null);
      if (sight === "doubt") continue;
      inSight(to, sight === "clear");
      const d = Math.hypot(to[0] - position[0], to[1] - position[1]);
      const isNear = d <= darkvision * gridSize;
      inDarkvision(to, sight === "clear" && isNear);

      const sources = sourcesOfAll.map((light) => {
        const far = Math.hypot(to[0] - light.position[0], to[1] - light.position[1]) / gridSize;
        const level: LightLevel =
          far <= light.bright ? "bright" : far <= light.bright + light.dim ? "dim" : "darkness";
        return {
          level,
          reach: level === "darkness" ? "blocked" : betweenLight(light, to),
        };
      });
      if (sources.some(({ reach }) => reach === "doubt")) continue;
      const isIndoors = scene.zones.some(({ polygon }) => isInside(to, polygon));
      const outdoors = ambient === "day" ? "bright" : ambient === "twilight" ? "dim" : "darkness";
      const level = brightest([
        isIndoors ? "darkness" : outdoors,
        ...sources.filter(({ reach }) => reach === "clear").map((source) => source.level),
      ]);
      const perceived = isNear && level !== "bright" ? (level === "dim" ? "bright" : "dim") : level;
      const expected =
        sight === "blocked" || perceived === "darkness"
          ? null
          : { level: perceived, gray: level === "darkness" };
      const actual = viewPoint([view], lighting, to);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        problems.push(`${what}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
      }
    }
  }

  for (const { light, bright, lit } of lighting.lights) {
    checkVertices(`lit of ${light.id}`, light.position, lit, (to) => betweenLight(light, to));
    const isBright = comparePolygon(`bright of ${light.id}`, bright);
    const isLit = comparePolygon(`lit of ${light.id}`, lit);
    for (const to of targetsFrom(light.position, scene, targetCount / 4, random)) {
      const reach = betweenLight(light, to);
      if (reach === "doubt") continue;
      const far = Math.hypot(to[0] - light.position[0], to[1] - light.position[1]) / gridSize;
      isBright(to, reach === "clear" && far <= light.bright);
      isLit(to, reach === "clear" && far <= light.bright + light.dim);
    }
  }
  expect(problems.slice(0, 5)).toEqual([]);
  return count;
}

/** Far more than needed, so that a busy machine does not fail the tests. */
const TIMEOUT = 30_000;

const AMBIENTS = ["day", "twilight", "night"] as const;

test(
  "polygons and point queries match brute force on generated maps",
  () => {
    const total = { blocked: 0, clear: 0, doubt: 0, polygon: 0 };
    for (let seed = 0; seed < 16; seed++) {
      const { scene, characters } = generateMap({ seed });
      const ambient = AMBIENTS[seed % 3] ?? "day";
      const count = check(scene, ambient, characters, 100, createRandom(seed));
      for (const key of ["blocked", "clear", "doubt", "polygon"] as const) total[key] += count[key];
    }
    // The comparison means something only if sure answers of both kinds are many.
    expect(total.blocked).toBeGreaterThan(5000);
    expect(total.clear).toBeGreaterThan(500);
    expect(total.polygon).toBeGreaterThan(10_000);
    expect(total.doubt).toBeLessThan(total.blocked / 10);
  },
  TIMEOUT,
);

test(
  "polygons and point queries match brute force on walls that cross and touch at random",
  () => {
    for (let seed = 0; seed < 400; seed++) {
      const random = createRandom(seed);
      // Few different coordinates: many walls share a vertex, overlap, cross or are aligned.
      const point = (): Point => [random.integer(0, 12) * 25, random.integer(0, 12) * 25];
      const walls: Point[][] = Array.from({ length: random.integer(0, 14) }, () =>
        Array.from({ length: random.integer(2, 4) }, point),
      );
      // Stems that end on another wall at a rounded point, and walls almost parallel to another.
      for (const [a, b] of [...walls]) {
        if (a === undefined || b === undefined) continue;
        const t = random.next();
        const foot: Point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
        if (random.next() < 0.4) walls.push([foot, point()]);
        if (random.next() < 0.2) walls.push([a, [b[0], Math.min(300, b[1] + 1e-4)]]);
      }
      const scene: VttScene = {
        format: "vtt-scene",
        version: 1,
        image: { width: 300, height: 300 },
        grid: { size: 25, offsetX: 0, offsetY: 0 },
        // A wall of zero length is not valid.
        walls: walls
          .filter((points) => new Set(points.map(String)).size > 1)
          .map((points, i) => ({ id: `w${i}`, points })),
        openings: [],
        lights: [0, 1].map((i) => ({
          id: `l${i}`,
          // One on the lattice, so that walls are often seen end-on or touched.
          position: i === 0 ? point() : [random.next() * 300, random.next() * 300],
          bright: random.integer(0, 4),
          dim: random.integer(0, 4),
          color: "#ffffff",
        })),
        zones: [{ id: "z", type: "indoor", polygon: [point(), point(), point(), point()] }],
      };
      const origins: Point[] = [point(), [random.next() * 300, random.next() * 300]];
      // A hair away from a vertex.
      const [x, y] = walls[0]?.[0] ?? [150, 150];
      origins.push([x + 1e-4, y + 2e-4]);
      check(scene, AMBIENTS[seed % 3] ?? "day", origins, 60, random);
    }
  },
  TIMEOUT,
);
