import { generateMap } from "@lucerna/engine/mapgen";
import type { Light, Opening, Point, Scene, Wall, Zone } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  hasTooMuchLight,
  lightLevelAt,
  lightScene,
  lightSources,
  maxLooks,
  prepareObstacles,
} from "../src/index.ts";

type LitScene = Pick<Scene, "image" | "walls" | "openings" | "grid" | "lights" | "zones" | "ambientLight">; // prettier-ignore

const SIDE = 10_000;
/** Short walls all over the map. */
const walls = (count: number): Wall[] =>
  Array.from({ length: count }, (_, i): Wall => {
    const at: Point = [200 + ((i * 7919) % 9_700), 200 + ((i * 104_729) % 9_700)];
    return { id: `w${i}`, points: [at, [at[0] + 20, at[1] + 10]] };
  });
const lights = (count: number, radius: number): Light[] =>
  Array.from({ length: count }, (_, i): Light => {
    const position: Point = [((i * 6_131) % 9_999) + 0.5, ((i * 3_571) % 9_999) + 0.5];
    return { id: `l${i}`, position, bright: 0, dim: radius, color: "#ffffff" };
  });
const scene = (parts: Partial<LitScene>): LitScene => ({
  image: { fileId: "map", width: SIDE, height: SIDE },
  grid: { size: 70, offsetX: 0, offsetY: 0 },
  ambientLight: "night",
  walls: [],
  openings: [],
  lights: [],
  zones: [],
  ...parts,
});
const sourcesOf = (lit: LitScene) => lightSources(prepareObstacles(lit), lit);

test.each([
  ["as large as the others of the tests", { seed: 1 }],
  ["of the largest map", { seed: 1, wallSegments: 5000, lights: 200, columns: 160, rows: 120 }],
])("all the light is computed %s", (_, size) => {
  const day: LitScene = { ...scene({}), ...generateMap(size).scene, ambientLight: "day", image: { fileId: "map", width: 14_000, height: 14_000 } }; // prettier-ignore
  expect(hasTooMuchLight(day)).toBe(false);
  const sources = sourcesOf(day);
  expect(sources.slice(0, day.lights.length)).toEqual(day.lights);
  expect(sources.length).toBeGreaterThan(day.lights.length);
});

test("past the limit the last lights give nothing, and so for every use", () => {
  const heavy = scene({ walls: walls(5_000), lights: lights(900, 1_000) });
  expect(hasTooMuchLight(heavy)).toBe(true);
  const sources = sourcesOf(heavy);
  expect(sources.length).toBeGreaterThan(10);
  expect(sources.length).toBeLessThan(100);
  expect(sources).toEqual(heavy.lights.slice(0, sources.length));
  expect(lightScene(prepareObstacles(heavy), heavy).lights.map(({ light }) => light)).toEqual(sources); // prettier-ignore
  const last = { ...heavy, lights: [...heavy.lights.slice(0, -1), ...lights(1, 1_000)] };
  expect(sourcesOf(last)).toEqual(sources);
});

test("small lights cost little", () => {
  expect(hasTooMuchLight(scene({ walls: walls(1_000), lights: lights(900, 4) }))).toBe(false);
  expect(hasTooMuchLight(scene({ walls: walls(1_000), lights: lights(900, 1_000) }))).toBe(true);
});

test("the limit does not depend on the doors and the time of day", () => {
  const openings = (state: "open" | "closed") =>
    Array.from({ length: 900 }, (_, i): Opening => ({ id: `o${i}`, type: "door", state, from: [100, i * 11], to: [100, i * 11 + 9] })); // prettier-ignore
  const edge = [Array.from({ length: 5_000 }, (_, i): Point => [100 + (i % 2) * 0.1, i * 2]), Array.from({ length: 5_000 }, (_, i): Point => [9_000, 9_999 - i * 2])]; // prettier-ignore
  const zones = edge.map((side, i): Zone => ({ id: `z${i}`, type: "indoor", polygon: [...side, [50 + i, 5_000]] })); // prettier-ignore
  const house = { walls: [{ id: "w", points: [[100, 0], [100, SIDE]] }] as Wall[], zones }; // prettier-ignore
  for (const ambientLight of ["day", "twilight", "night"] as const) {
    for (const state of ["open", "closed"] as const) {
      expect(hasTooMuchLight(scene({ ...house, openings: openings(state), ambientLight }))).toBe(true); // prettier-ignore
    }
  }
  const few = { ...house, openings: openings("open").slice(0, 100), ambientLight: "day" } as const;
  expect(hasTooMuchLight(scene(few))).toBe(false);
});

test("an opening with too many walls beside it stays wall", () => {
  const beside = (count: number) => {
    const wall = Array.from({ length: count }, (_, i): Wall => ({ id: `w${i}`, points: [[100, 0], [100, 300 + i]] })); // prettier-ignore
    const openings: Opening[] = [{ id: "o", type: "window", from: [100, 100], to: [100, 200] }];
    const lit = scene({ walls: wall, openings, lights: [{ ...lights(1, 9)[0], position: [50, 150] } as Light] }); // prettier-ignore
    return lightLevelAt(lightScene(prepareObstacles(lit), lit), [150, 150]);
  };
  expect(beside(50)).toBe("dim");
  expect(beside(100)).toBe("darkness");
});

test("a party always looks, and a crowd only among few walls", () => {
  expect(maxLooks(prepareObstacles(scene({ walls: walls(500) })))).toBeGreaterThan(100);
  const huge = prepareObstacles(scene({ walls: Array.from({ length: 10 }, () => walls(5_000)).flat() })); // prettier-ignore
  expect(maxLooks(huge)).toBe(6);
});
