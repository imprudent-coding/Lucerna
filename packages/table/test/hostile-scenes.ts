import type { Light, Opening, Point, Scene, Wall, Zone } from "@lucerna/schema";
import type { Random } from "./random-commands.ts";

/** What a scene is made of, each as many and as bad as the schema allows. */
const SIDE = 10_000;
const MANY = 990;
type Parts = Partial<Pick<Scene, "walls" | "openings" | "lights" | "zones" | "grid">>;

const range = <Item>(count: number, make: (index: number) => Item) =>
  Array.from({ length: count }, (_, index) => make(index));

const wall = (id: string, ...points: Point[]): Wall => ({ id, points });
const upright = (id: string, x: number): Wall => wall(id, [x, 0], [x, SIDE]);
const onWall = (id: string, from: number, to: number, x = 100) => ({ id, from: [x, from] as Point, to: [x, to] as Point }); // prettier-ignore
const window = (...place: Parameters<typeof onWall>): Opening => ({ ...onWall(...place), type: "window" }); // prettier-ignore
const secret = (...place: Parameters<typeof onWall>): Opening => ({ ...onWall(...place), type: "secret_door", state: "closed" }); // prettier-ignore
const light = (id: string, position: Point, dim: number): Light => ({ id, position, bright: 0, dim, color: "#ffffff" }); // prettier-ignore
const house = (id: string, left: number, right: number): Zone => ({ id, type: "indoor", polygon: [[left, 0], [right, 0], [right, SIDE], [left, SIDE]] }); // prettier-ignore

/** Each makes one step of the server give as much as it can for what it receives. */
export const HOSTILE: Record<string, (random: Random) => Parts> = {
  "windows split by secret doors": (random) => ({
    walls: [upright("w", 100)],
    openings: [
      ...range(500, (i) => window(`o${i}`, random.next() * 50, SIDE - random.next() * 50)),
      ...range(490, (i) => secret(`s${i}`, 100 + i * 20, 105 + i * 20 + random.next() * 9)),
    ],
  }),
  "windows split and then closed": (random) => ({
    walls: [upright("w", 100)],
    openings: [
      ...range(500, (i) => window(`o${i}`, 50 + random.next() * 50, SIDE - 100)),
      ...range(489, (i) => secret(`s${i}`, 100 + i * 20, 110 + i * 20)),
      secret("all", 0, SIDE),
    ],
  }),
  "walls that cross under windows": (random) => ({
    walls: range(300, (i) => wall(`w${i}`, [100 + random.next() * 1.8, 0], [100 + random.next() * 1.8, SIDE])), // prettier-ignore
    openings: range(MANY, (i) => window(`o${i}`, 10 + i, 9_000 + i, 100.9)),
  }),
  "walls that end around secret doors": (random) => ({
    walls: range(4_000, (i) => {
      const turn = random.next() * 2 * Math.PI;
      return wall(
        `w${i}`,
        [200 + Math.cos(turn) * 1.5, 200 + Math.sin(turn) * 1.5],
        [9_000, i * 2],
      );
    }),
    openings: range(MANY, (i) => ({ ...secret(`s${i}`, 0, 0), from: [200, 200], to: [800, 100 + i] })), // prettier-ignore
  }),
  "lights that reach every wall": (random) => ({
    walls: range(4_000, (i) => {
      const at: Point = [random.next() * 9_000, random.next() * 9_000];
      return wall(`w${i}`, at, [at[0] + 20, at[1] + 10]);
    }),
    lights: range(MANY, (i) => light(`l${i}`, [9_100 + random.next() * 800, random.next() * SIDE], 1_000)), // prettier-ignore
  }),
  "wide windows in small squares": () => ({
    walls: [upright("w", 100)],
    openings: range(MANY, (i) => window(`o${i}`, i * 10, i * 10 + 9)),
    zones: [house("z", 100, SIDE)],
    grid: { size: 1, offsetX: 0, offsetY: 0 },
  }),
  "daylight in large circles": () => ({
    walls: [upright("w", 100)],
    openings: range(MANY, (i) => window(`o${i}`, i * 10, i * 10 + 9)),
    zones: [house("z", 100, SIDE)],
    grid: { size: 1_100, offsetX: 0, offsetY: 0 },
  }),
  "zones with many corners beside windows": () => ({
    walls: [upright("w", 100)],
    openings: range(MANY, (i) => window(`o${i}`, i * 10, i * 10 + 9)),
    zones: range(9, (k): Zone => ({ id: `z${k}`, type: "indoor", polygon: range(4_990, (i): Point => [100 + k * 900 + i * 0.17, (i % 2) * SIDE]) })), // prettier-ignore
  }),
  "a wall in very many pieces": (random) => ({
    walls: range(9, (k) => wall(`w${k}`, ...range(4_990, (i): Point => [100 + k * 900 + random.next(), i * 2]))), // prettier-ignore
    openings: range(MANY, (i) => window(`o${i}`, i * 10, i * 10 + 9)),
  }),
};
