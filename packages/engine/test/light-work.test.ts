import { generateMap } from "@lucerna/engine/mapgen";
import type { Light, Opening, Point, Scene, Wall, Zone } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  lightLevelAt,
  lightScene,
  lightSources,
  maxLooks,
  measureScene,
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
const hasTooMuchLight = (lit: LitScene) => measureScene(lit).isTooMuch;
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

test("a window in a straight wall of many short pieces is cut like any other", () => {
  const points = Array.from({ length: 101 }, (_, i): Point => [100, i * 7]);
  const lit = scene({
    walls: [{ id: "w", points }],
    openings: [{ id: "o", type: "window", from: [100, 150], to: [100, 500] }],
    lights: [{ ...(lights(1, 9)[0] as Light), position: [50, 300] }],
  });
  expect(hasTooMuchLight(lit)).toBe(false);
  expect(lightLevelAt(lightScene(prepareObstacles(lit), lit), [150, 300])).toBe("dim");
});

/** Walls that cross each other within the width of a door, and doors along them. */
const bundle = (doors: number) =>
  scene({
    walls: Array.from({ length: 60 }, (_, i): Wall => ({ id: `w${i}`, points: [[100 + (i % 30) * 0.06, 0], [101.8 - ((i * 7) % 30) * 0.06, 9_000]] })), // prettier-ignore
    openings: Array.from({ length: doors }, (_, i): Opening => ({ id: `o${i}`, type: "door", state: "open", from: [100.9, 500 + i * 10], to: [100.9, 8_000 + i] })), // prettier-ignore
  });

test.each([40, 400])("%d doors along walls that cross do not multiply them", (doors) => {
  const heavy = bundle(doors);
  expect(hasTooMuchLight(heavy)).toBe(true);
  const { segments, work, openings } = prepareObstacles(heavy);
  expect(work).toBe(1);
  expect(segments.length).toBeLessThan(25_000);
  expect(openings).toHaveLength(doors);
});

test("a party always looks, and a crowd only among few walls", () => {
  expect(maxLooks(prepareObstacles(scene({ walls: walls(500) })))).toBeGreaterThan(100);
  const huge = prepareObstacles(scene({ walls: Array.from({ length: 10 }, () => walls(5_000)).flat() })); // prettier-ignore
  expect(maxLooks(huge)).toBe(6);
});
