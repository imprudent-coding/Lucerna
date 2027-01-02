import { crossesItself, pointInPolygon } from "@lucerna/engine";
import type { Light, Point, Scene, Wall } from "@lucerna/schema";
import { expect, test } from "vitest";
import { findAny } from "../src/gm/editor/find.ts";
import { aimLight, circleHandle, duplicateLights, keepOffWalls, LIGHT_PRESETS, nextPreset, withCircle } from "../src/gm/editor/lights.ts"; // prettier-ignore
import { roomsOf } from "../src/gm/editor/rooms.ts";
import { labelPlace, sideCrosses, zoneAround, zoneProblem } from "../src/gm/editor/zones.ts";

const wall = (id: string, ...points: Point[]): Wall => ({ id, points });
const light: Light = { id: "l", position: [350, 350], bright: 4, dim: 4, color: "#ffffff" };
const scene = {
  image: { fileId: "map", width: 700, height: 700 },
  grid: { size: 70, offsetX: 0, offsetY: 0 },
  walls: [],
  openings: [],
  lights: [],
  zones: [],
} as unknown as Scene;
const SNAP = { scale: 1, isSnapping: true };

const sorted = (room: Point[] | null) => room?.map(([x, y]) => `${x},${y}`).sort();

test("a room is found between walls that cross, end along others, or lead nowhere", () => {
  const find = roomsOf([
    wall("outside", [0, 0], [200, 0], [200, 100], [0, 100], [0, 0]),
    wall("crossing", [100, -50], [100, 150]),
    wall("dead end", [150, 0], [150, 50]),
  ]);
  expect(sorted(find([50, 50]))).toEqual(["0,0", "0,100", "100,0", "100,100"]);
  expect(sorted(find([170, 50]))).toEqual(["100,0", "100,100", "200,0", "200,100"]);
  expect(find([300, 50])).toBe(null);
  expect(find([100, 130])).toBe(null);
});

test("a pillar in a room, loose or joined to a wall, is part of the room", () => {
  const room = wall("room", [0, 0], [200, 0], [200, 100], [0, 100], [0, 0]);
  const loose = wall("pillar", [90, 40], [110, 40], [110, 60], [90, 60], [90, 40]);
  const whole = ["0,0", "0,100", "200,0", "200,100"];
  expect(sorted(roomsOf([room, loose])([20, 50]))).toEqual(whole);
  const joined = roomsOf([room, loose, wall("bridge", [110, 50], [200, 50])])([20, 50]);
  expect(sorted(joined)).toEqual(whole);
  expect(sorted(roomsOf([room, loose])([100, 50]))).toHaveLength(4);
});

test("a gap leaves no room", () => {
  const find = roomsOf([wall("open", [0, 0], [200, 0], [200, 100], [0, 100], [0, 2])]);
  expect(find([50, 50])).toBe(null);
});

test("every room found on random walls is a zone that can be saved, around the point", () => {
  let seed = 7;
  const random = (max: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor((seed / 2147483648) * max);
  };
  let found = 0;
  for (let turn = 0; turn < 400; turn++) {
    const walls = Array.from({ length: 12 }, (_, index) =>
      wall(`${index}`, [random(20) * 10, random(20) * 10], [random(20) * 10, random(20) * 10]),
    );
    const point: Point = [random(200) + 0.37, random(200) + 0.41];
    const room = roomsOf(walls)(point);
    if (!room) continue;
    found++;
    expect(pointInPolygon(point, room)).toBe(true);
    expect(crossesItself(room)).toBe(false);
  }
  expect(found).toBeGreaterThan(20);
});

test("a side that crosses or touches the others is refused, and the closing one is not", () => {
  const points: Point[] = [[0, 0], [100, 0], [100, 100]]; // prettier-ignore
  expect(sideCrosses(points, [50, -50])).toBe(true);
  expect(sideCrosses(points, [50, 0])).toBe(true);
  expect(sideCrosses(points, [100, 50])).toBe(true);
  expect(sideCrosses(points, [0, 100])).toBe(false);
  expect(sideCrosses(points, [0, 0])).toBe(false);
  expect(zoneProblem([[0, 0], [100, 100], [100, 0], [0, 100]])).toBe("crosses"); // prettier-ignore
  expect(zoneProblem([[0, 0], [50, 0], [100, 0]])).toBe("flat"); // prettier-ignore
  expect(zoneProblem([[0, 0], [100, 0]])).toBe("flat"); // prettier-ignore
  expect(zoneProblem(points)).toBe(null);
});

test("the name of a zone is inside it, also where its middle is not", () => {
  const horseshoe: Point[] = [[0, 0], [300, 0], [300, 300], [200, 300], [200, 100], [100, 100], [100, 300], [0, 300]]; // prettier-ignore
  const { point, width } = labelPlace(horseshoe);
  expect(pointInPolygon(point, horseshoe)).toBe(true);
  expect(width).toBe(300);
});

test("the name of a zone is where no wall crosses it", () => {
  const house: Point[] = [[0, 0], [600, 0], [600, 400], [0, 400]]; // prettier-ignore
  const outside = wall("outside", ...house, [0, 0]);
  expect(labelPlace(house, [outside]).point).toEqual([300, 72]);
  const upright = labelPlace(house, [outside, wall("w", [200, 0], [200, 400])]);
  expect(upright).toEqual({ point: [400, 72], width: 400 });
  // Along the name, a little lower than its middle.
  const [, y] = labelPlace(house, [outside, wall("w", [0, 80], [600, 80])]).point;
  expect(Math.abs(y - 80)).toBeGreaterThan(30);
  // A slanted wall takes the whole width that it has behind the name.
  const slanted = labelPlace(house, [wall("w", [250, 0], [350, 400])]);
  expect(slanted.width).toBeLessThan(600 - 268);
  expect(labelPlace(house, [wall("far", [900, 0], [900, 400])]).width).toBe(600);
});

test("a click finds the smallest zone around", () => {
  const square = (id: string, side: number) => ({ id, type: "indoor" as const, polygon: [[0, 0], [side, 0], [side, side], [0, side]] as Point[] }); // prettier-ignore
  const zones = [square("large", 200), square("small", 100)];
  expect(zoneAround(zones, [50, 50])?.id).toBe("small");
  expect(zoneAround(zones, [150, 50])?.id).toBe("large");
  expect(zoneAround(zones, [250, 50])).toBe(null);
});

test("a light goes to the middle of a square, and never on a wall", () => {
  expect(aimLight(scene, [100, 110], SNAP).point).toEqual([105, 105]);
  expect(aimLight(scene, [100, 110], { ...SNAP, isSnapping: false }).point).toEqual([100, 110]);
  const walls = [wall("w", [140, 0], [140, 700]), wall("v", [0, 210], [700, 210])];
  const near = (x: number, y: number) => aimLight({ ...scene, walls }, [x, y], SNAP).point;
  expect(near(139, 30)).toEqual([133, 30]);
  expect(near(141, 30)).toEqual([147, 30]);
  expect(Math.abs(near(140, 30)[0] - 140)).toBeCloseTo(7);
  const [x, y] = near(139, 209);
  expect([x, y]).toEqual([133, 203]);
});

test("a circle moves alone, until it meets the other", () => {
  expect(withCircle(light, "bright", 6)).toMatchObject({ bright: 6, dim: 2 });
  expect(withCircle(light, "bright", 10)).toMatchObject({ bright: 10, dim: 0 });
  expect(withCircle(light, "dim", 6)).toMatchObject({ bright: 4, dim: 2 });
  expect(withCircle(light, "dim", 2)).toMatchObject({ bright: 2, dim: 0 });
  expect(withCircle(light, "dim", 8)).toBe(light);
  expect(circleHandle({ ...light, position: [680, 350] }, "bright", scene)).toEqual([400, 350]);
});

test("presets go round, and copies are beside the originals", () => {
  expect(LIGHT_PRESETS.torch).toMatchObject({ bright: 4, dim: 4 });
  expect(nextPreset([LIGHT_PRESETS.torch])).toBe("lantern");
  expect(nextPreset([LIGHT_PRESETS.magic])).toBe("candle");
  expect(nextPreset([LIGHT_PRESETS.torch, LIGHT_PRESETS.magic])).toBe("candle");
  const lights = [light, { ...light, id: "edge", position: [690, 10] as Point }];
  const copied = duplicateLights({ ...scene, lights }, new Set(["l", "edge"]), () => `${Math.random()}`); // prettier-ignore
  expect(copied.scene.lights.slice(2).map(({ position }) => position)).toEqual([[350, 420], [690, 80]]); // prettier-ignore
  expect(copied.added.size).toBe(2);
});

test("the line of a circle is taken by a drag of a selected light, not by a click", () => {
  const lit = { ...scene, lights: [light] };
  const on: Point = [350, 350 + 280];
  const find = (selected: string[], onlyHandles: boolean) =>
    findAny(lit, on, { reach: 11, selected: new Set(selected), onlyHandles });
  expect(find(["l"], false)).toMatchObject({ kind: "circle", circle: "bright" });
  expect(find(["l"], true)).toBe(null);
  expect(find([], false)).toBe(null);
});

test("a light is never on a wall, whatever brings it there", () => {
  const room = wall("room", [0, 0], [700, 0], [700, 700], [0, 700], [0, 0]);
  const walls = [room, wall("middle", [350, 0], [350, 700]), wall("slanted", [0, 0], [700, 700])];
  const closed = { ...scene, walls };
  const clear = ([x, y]: Point) =>
    Math.min(x, y, 700 - x, 700 - y, Math.abs(x - 350), Math.abs(x - y) / Math.SQRT2);
  for (const isSnapping of [true, false]) {
    const least = isSnapping ? 6.9 : 0.9;
    for (let x = -50; x <= 750; x += 25) {
      for (let y = -50; y <= 750; y += 25) {
        const { point } = aimLight(closed, [x, y], { scale: 1, isSnapping });
        expect(clear(point), `${x} ${y}`).toBeGreaterThan(least);
        if (Math.abs(x - 350) > 1) expect(point[0] > 350).toBe(x > 350);
      }
    }
  }
  const lights = [
    { ...light, position: [350, 105] as Point },
    { ...light, id: "far", position: [280, 105] as Point },
  ];
  const kept = keepOffWalls({ ...closed, lights }, new Set(["l", "far"]), true);
  expect(clear(kept.lights[0]?.position ?? [0, 0])).toBeGreaterThan(6.9);
  expect(kept.lights[1]).toBe(lights[1]);
  const one = { ...closed, lights: lights.slice(1) };
  const copies = duplicateLights(one, new Set(["far"]), () => "copy").scene.lights;
  expect(clear(copies[1]?.position ?? [0, 0])).toBeGreaterThan(6.9);
});

test("the side of the pointer wins over the middle of the square", () => {
  const walls = [wall("w", [110, 0], [110, 700])];
  const at = (x: number) => aimLight({ ...scene, walls }, [x, 105], SNAP).point[0];
  expect(at(117)).toBe(117);
  expect(at(112)).toBe(117);
  expect(at(108)).toBe(103);
});

test("a copy is never on another light", () => {
  const at = (id: string, x: number): Light => ({ ...light, id, position: [x, 105] });
  const lights = [at("a", 105), at("b", 175), at("c", 245)];
  let count = 0;
  const copied = duplicateLights({ ...scene, lights }, new Set(["a", "b"]), () => `n${count++}`);
  expect(new Set(copied.scene.lights.map(({ position }) => position.join())).size).toBe(5);
});

test("a zone with too many corners says so", () => {
  const round = Array.from({ length: 5001 }, (_, index): Point => {
    const turn = (index / 5001) * 2 * Math.PI;
    return [350 + 300 * Math.cos(turn), 350 + 300 * Math.sin(turn)];
  });
  expect(zoneProblem(round)).toBe("tooMany");
});
