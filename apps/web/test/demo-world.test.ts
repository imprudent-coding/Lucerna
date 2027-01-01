import type { AmbientLight } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  doorAt,
  drawDoors,
  drawLight,
  drawMap,
  drawSight,
  drawTokens,
  fit,
  Painter,
  preparePicture,
  tokenAt,
  type Viewer,
} from "../src/demo/picture.ts";
import { readSeed } from "../src/demo/seed.ts";
import {
  changeCharacter,
  createWorld,
  moveCharacter,
  setAmbientLight,
  toggleDoor,
  type World,
} from "../src/demo/world.ts";
import type { MapRenderer } from "../src/rendering/map-renderer.ts";

const world = createWorld(1);
const idsSeen = (from: World, viewer: Viewer) => drawTokens(from, viewer, "c1").map(({ id }) => id);
const openingOf = (type: string) => {
  const opening = world.scene.openings.find((candidate) => candidate.type === type);
  if (!opening) throw new Error(`The map has no ${type}`);
  const { id, from, to } = opening;
  return { id, middle: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] as const };
};

test("the map has the size that the specification asks for", () => {
  const segments = world.scene.walls.reduce((sum, { points }) => sum + points.length - 1, 0);
  expect([segments, world.scene.lights.length, world.views.length]).toEqual([500, 10, 5]);
});

test("moving a token computes only its own view", () => {
  const moved = moveCharacter(world, "c2", [-50, 100]);
  expect(moved.views[1]?.creature.position).toEqual([0, 100]);
  expect(moved.views[1]).not.toBe(world.views[1]);
  expect(moved.views[0]).toBe(world.views[0]);
  expect(moved.lighting).toBe(world.lighting);
  expect(moved.obstacles).toBe(world.obstacles);
});

test("a door opens, closes again and computes everything", () => {
  const { id } = openingOf("door");
  const isOpen = (from: World) => drawDoors(from).filter((door) => door.isOpen).length;
  const once = toggleDoor(world, id);
  expect(Math.abs(isOpen(once) - isOpen(world))).toBe(1);
  expect(once.lighting).not.toBe(world.lighting);
  expect(once.views[0]).not.toBe(world.views[0]);
  expect(toggleDoor(once, id).scene).toEqual(world.scene);
});

test("secret doors and windows do not open, and only doors answer to a click", () => {
  for (const type of ["secret_door", "window"]) {
    const { id, middle } = openingOf(type);
    expect(toggleDoor(world, id)).toBe(world);
    expect(doorAt(world, middle)).toBeUndefined();
  }
  const { id, middle } = openingOf("door");
  expect(doorAt(world, middle)).toBe(id);
});

test("a secret door is drawn as a wall, except when everything is shown", () => {
  for (const viewer of ["party", "c1"] as const) {
    const map = drawMap(world, viewer);
    expect(map.secretDoors).toEqual([]);
    expect(map.walls).toHaveLength(world.cut.walls.length + 1);
  }
  const map = drawMap(world, "everything");
  expect(map.secretDoors).toHaveLength(1);
  expect(map.walls).toHaveLength(world.cut.walls.length);
});

test.each<[AmbientLight, string]>([
  ["day", "bright"],
  ["twilight", "dim"],
  ["night", "darkness"],
])("the ambient light at %s is %s outdoors", (ambientLight, level) => {
  const changed = setAmbientLight(world, ambientLight);
  expect(drawLight(changed).outdoors).toBe(level);
  expect(drawMap(changed, "party").indoor).toHaveLength(2);
  expect(changed.views).toBe(world.views);
});

test("lit areas and sight stay separate, with their centers", () => {
  const { lights } = drawLight(world);
  expect(lights).toHaveLength(10);
  expect(lights[0]?.lit.center).toEqual(world.scene.lights[0]?.position);
  const party = drawSight(world, "party");
  expect(party?.sight).toHaveLength(5);
  // Two of the five characters start without darkvision.
  expect(party?.darkvision.filter(({ polygon }) => polygon.length > 0)).toHaveLength(3);
  expect(drawSight(world, "c2")?.sight).toEqual([party?.sight[1]]);
  expect(drawSight(world, "everything")).toBeNull();
});

test("a character always sees its own token, and the others only if visible", () => {
  const ids = world.views.map(({ creature }) => creature.id) as Extract<Viewer, `c${number}`>[];
  for (const id of ids) {
    const blind = changeCharacter(world, id, { contributes: false, darkvision: 0 });
    expect(drawSight(blind, id)?.sight[0]?.polygon).toEqual([]);
    expect(idsSeen(blind, id)).toEqual([id]);
    expect(idsSeen(blind, "party")).toEqual(ids);
    expect(idsSeen(blind, "everything")).toEqual(ids);
  }
  // In the dark, beside a character with darkvision, then behind a wall.
  const [x, y] = world.views[0]?.creature.position ?? [0, 0];
  const beside = moveCharacter(world, "c2", [x + 70, y]);
  expect(drawTokens(beside, "c1", "c1")[1]).toMatchObject({ id: "c2", level: "dim", isGray: true });
  expect(idsSeen(moveCharacter(world, "c2", [35, 35]), "c1")).toEqual(["c1"]);
});

test("the token on top is the one found under a point", () => {
  const position = world.views[0]?.creature.position ?? [0, 0];
  const tokens = drawTokens(moveCharacter(world, "c4", position), "party", "c1");
  expect(tokenAt(tokens, [position[0] + 20, position[1]])?.id).toBe("c4");
  expect(tokenAt(tokens, [position[0] + 30, position[1]])).toBeUndefined();
});

test("the painter passes only what changed", () => {
  const calls: string[] = [];
  const renderer = new Proxy({} as MapRenderer, {
    get: (_, name) => () => void calls.push(String(name)),
  });
  const painter = new Painter(renderer);
  const callsFor = (next: World, viewer: Viewer = "party") => {
    calls.length = 0;
    painter.show(preparePicture(next, viewer, "c1"));
    return calls.slice(0, -2);
  };
  expect(callsFor(world)).toEqual(["setMap", "setDoors", "setLight", "setSight"]);
  expect(calls.slice(-2)).toEqual(["setTokens", "draw"]);
  expect(callsFor(moveCharacter(world, "c1", [100, 100]))).toEqual(["setSight"]);
  expect(callsFor(world)).toEqual(["setSight"]);
  expect(callsFor(setAmbientLight(world, "day"))).toEqual(["setLight"]);
  callsFor(world);
  expect(callsFor(toggleDoor(world, openingOf("door").id))).toEqual([
    "setDoors",
    "setLight",
    "setSight",
  ]);
  callsFor(world);
  expect(callsFor(world, "everything")).toEqual(["setMap", "setSight"]);
});

test("the map fits in the space and keeps its proportions", () => {
  expect(fit({ width: 200, height: 100 }, { width: 100, height: 100 })).toEqual({
    width: 100,
    height: 50,
  });
  expect(fit({ width: 200, height: 100 }, { width: 900, height: 100 }).width).toBe(200);
});

test.each([
  ["?seed=42", 42],
  ["?seed=0", 0],
  ["", 1],
  ["?seed=", 1],
  ["?seed=-3", 1],
  ["?seed=1.5", 1],
  ["?seed=abc", 1],
  ["?seed=99999999999999999999", 1],
])("the seed in %j is %i", (query, seed) => {
  expect(readSeed(query)).toBe(seed);
});
