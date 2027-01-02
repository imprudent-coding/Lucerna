import { lightFrom, lightScene, prepareObstacles } from "@lucerna/engine";
import { generateMap } from "@lucerna/engine/mapgen";
import type { Scene } from "@lucerna/schema";
import { beforeEach, expect, test, vi } from "vitest";
import { SceneLight, type LitScene } from "../src/map/scene-light.ts";

vi.mock("@lucerna/engine", async (importActual) => {
  const actual = await importActual<typeof import("@lucerna/engine")>();
  return {
    ...actual,
    lightFrom: vi.fn(actual.lightFrom),
    prepareObstacles: vi.fn(actual.prepareObstacles),
  };
});
beforeEach(() => vi.clearAllMocks());

const map = (lights = 10): LitScene => ({
  ...generateMap({ seed: 1, lights }).scene,
  ambientLight: "night",
});
/** How many sources were computed since the last time. */
const computed = () => {
  const count = vi.mocked(lightFrom).mock.calls.length;
  vi.clearAllMocks();
  return count;
};

test("the result is that of the engine", () => {
  const scene = map();
  const light = new SceneLight().update(scene);
  const { lights } = lightScene(prepareObstacles(scene), scene);
  expect(light?.outdoors).toBe("darkness");
  expect(light?.indoor).toEqual(scene.zones.map(({ polygon }) => polygon));
  expect(light?.lights).toEqual(
    lights.map(({ light: { color, position: center }, bright, lit }) => ({
      color,
      bright: { center, polygon: bright },
      lit: { center, polygon: lit },
    })),
  );
});

test("nothing is computed by day without zones", () => {
  const light = new SceneLight();
  expect(light.update({ ...map(), ambientLight: "day", zones: [] })).toBeNull();
  expect(lightFrom).not.toHaveBeenCalled();
  expect(prepareObstacles).not.toHaveBeenCalled();
  expect(light.update({ ...map(), ambientLight: "day" })).not.toBeNull();
});

test("only what changed is computed again", () => {
  const light = new SceneLight();
  const scene = map();
  const first = light.update(scene);
  expect(computed()).toBe(10);

  // Another name, for example.
  expect(light.update({ ...scene })).toBe(first);
  expect(computed()).toBe(0);

  const moved = {
    ...scene,
    lights: scene.lights.map((source, i) =>
      i === 3
        ? { ...source, position: [source.position[0] + 5, source.position[1]] as const }
        : source,
    ),
  } as LitScene;
  const second = light.update(moved);
  expect(prepareObstacles).not.toHaveBeenCalled();
  expect(computed()).toBe(1);
  expect(second?.lights.filter((drawing, i) => drawing !== first?.lights[i])).toHaveLength(1);

  const indoors = light.update({ ...moved, zones: [] });
  expect(computed()).toBe(0);
  expect(indoors?.lights).toEqual(second?.lights);
  expect(indoors?.indoor).toEqual([]);

  light.update({ ...moved, zones: [], grid: { ...moved.grid, size: 50 } });
  expect(computed()).toBe(10);
});

test("a scene that arrives again from the server keeps what is equal", () => {
  const light = new SceneLight();
  const scene = map(30);
  const first = light.update(scene);
  computed();
  const copy = structuredClone(scene);
  expect(light.update(copy)).toBe(first);
  expect(computed()).toBe(0);

  const opened = structuredClone(copy);
  const door = opened.openings.find(({ type }) => type === "door");
  if (door?.type !== "door") throw new Error("There is no door");
  door.state = door.state === "open" ? "closed" : "open";
  const second = light.update(opened);
  expect(computed()).toBeLessThan(30);
  expect(second?.indoor[0]).toBe(first?.indoor[0]);
  expect(second).toEqual(new SceneLight().update(opened));
});

test("any change gives the same light as computing everything again", () => {
  const start = map(30);
  const kept = new SceneLight();
  kept.update(start);
  computed();
  let scene = start;
  let reused = 0;
  const changes: ((scene: LitScene, i: number) => Partial<Scene>)[] = [
    ({ openings }, i) => ({
      openings: openings.map((opening, j) =>
        opening.type === "door" && j === i % openings.length
          ? { ...opening, state: opening.state === "open" ? "closed" : "open" }
          : opening,
      ),
    }),
    ({ walls }, i) => ({
      walls: walls.map((wall, j) =>
        j === i % walls.length
          ? { ...wall, points: wall.points.map(([x, y], k) => [k === 1 ? x + 9 : x, y]) }
          : wall,
      ),
    }),
    ({ walls }, i) => ({ walls: walls.filter((_, j) => j !== i % walls.length) }),
    ({ lights }, i) => ({ lights: lights.filter((_, j) => j !== i % lights.length) }),
    ({ lights }) => ({ lights: [...lights].reverse() }),
  ];
  for (let i = 0; i < 40; i++) {
    scene = { ...scene, ...changes[i % changes.length]?.(scene, i * 7) };
    const light = kept.update(scene);
    reused += scene.lights.length - computed();
    expect(light).toEqual(new SceneLight().update(scene));
    computed();
  }
  expect(reused).toBeGreaterThan(300);
});

test("opening a door lights what is behind it", () => {
  const scene = (state: "open" | "closed"): LitScene => ({
    image: { width: 200, height: 100 },
    grid: { size: 10, offsetX: 0, offsetY: 0 },
    ambientLight: "night",
    walls: [
      {
        id: "wall",
        points: [
          [100, 0],
          [100, 100],
        ],
      },
    ],
    openings: [{ id: "door", type: "door", state, from: [100, 40], to: [100, 60] }],
    lights: [{ id: "torch", position: [50, 50], bright: 10, dim: 0, color: "#ffffff" }],
    zones: [],
  });
  const light = new SceneLight();
  const farthest = (state: "open" | "closed") =>
    Math.max(...(light.update(scene(state))?.lights[0]?.lit.polygon.map(([x]) => x) ?? []));
  expect(farthest("closed")).toBeCloseTo(100);
  expect(farthest("open")).toBeCloseTo(150, 0);
  expect(farthest("closed")).toBeCloseTo(100);
});

test("daylight is kept and computed again like the lights", () => {
  const scene: LitScene = { ...map(), ambientLight: "day" };
  const light = new SceneLight();
  const all = light.update(scene)?.lights.length ?? 0;
  expect(all).toBeGreaterThan(10);
  expect(computed()).toBe(all);
  expect(light.update(structuredClone(scene))?.lights).toHaveLength(all);
  expect(computed()).toBe(0);

  let changed = scene;
  let reused = 0;
  for (let i = 0; i < 12; i++) {
    const openings = changed.openings.map((opening, j) =>
      opening.type === "door" && j % 12 === i
        ? { ...opening, state: opening.state === "open" ? ("closed" as const) : ("open" as const) }
        : opening,
    );
    const ambientLight = i % 4 === 3 ? "twilight" : "day";
    changed = { ...changed, openings, ambientLight, zones: scene.zones.slice(0, i === 6 ? 1 : 2) };
    const next = light.update(changed);
    reused += (next?.lights.length ?? 0) - computed();
    const areas = lightScene(prepareObstacles(changed), changed).lights;
    expect(next?.lights.map(({ lit }) => lit.polygon)).toEqual(areas.map(({ lit }) => lit));
    vi.clearAllMocks();
  }
  expect(reused).toBeGreaterThan(100);
});
