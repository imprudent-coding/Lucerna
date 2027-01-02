import type { AmbientLight, Light, Opening, Zone } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import {
  lightLevelAt,
  lightScene,
  pointInPolygon,
  prepareObstacles,
  type Point,
} from "../src/index.ts";

/** Squares of 10 pixels, on a map of 40 x 40. Everything below is in squares. */
const GRID = 10;
const SIDE = 40;

type XY = [number, number];
type Kind = "window" | "open" | "closed" | "secret";
type Hole = [kind: Kind, from: XY, to: XY];

interface Plan {
  walls?: XY[][];
  holes?: Hole[];
  zones?: XY[][];
  ambient?: AmbientLight;
  lights?: Light[];
}

const scaled = ([x, y]: XY): XY => [x * GRID, y * GRID];
const box = (x: number, y: number, width: number, height: number): XY[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];
const closed = (corners: XY[]): XY[] => [...corners, ...corners.slice(0, 1)];

function build({ walls = [], holes = [], zones = [], ambient = "day", lights = [] }: Plan) {
  const openings = holes.map(([kind, from, to], i): Opening => {
    const place = { id: `o${i}`, from: scaled(from), to: scaled(to) };
    if (kind === "window") return { ...place, type: "window" };
    if (kind === "secret") return { ...place, type: "secret_door", state: "closed" };
    return { ...place, type: "door", state: kind };
  });
  const obstacles = prepareObstacles({
    image: { width: SIDE * GRID, height: SIDE * GRID },
    walls: walls.map((points, i) => ({ id: `w${i}`, points: points.map(scaled) })),
    openings,
  });
  const lighting = lightScene(obstacles, {
    grid: { size: GRID, offsetX: 0, offsetY: 0 },
    lights,
    zones: zones.map((polygon, i): Zone => ({ id: `z${i}`, type: "indoor", polygon: polygon.map(scaled) })), // prettier-ignore
    ambientLight: ambient,
  });
  return { lighting, at: (x: number, y: number) => lightLevelAt(lighting, [x * GRID, y * GRID]) };
}

/** A room of 20 x 20 squares, with its left wall at x = 10 and that on the right at x = 30. */
const ROOM = box(10, 10, 20, 20);
const LEFT: [XY, XY] = [[10, 19], [10, 20]]; // prettier-ignore
const room = (kind: Kind, more: Plan = {}) =>
  build({ walls: [closed(ROOM)], holes: [[kind, ...LEFT]], zones: [ROOM], ...more });

describe("daylight", () => {
  test.each(["window", "open"] as const)("by day it enters, then fades: %s", (kind) => {
    const { at } = room(kind);
    expect([10.1, 13.9, 14.1, 17.9, 18.1].map((x) => at(x, 19.5))).toEqual(["bright", "bright", "dim", "dim", "darkness"]); // prettier-ignore
    expect(at(9, 19.5)).toBe("bright");
    expect(at(11, 28)).toBe("darkness");
  });

  test("at twilight only dim light enters, and at night nothing", () => {
    const twilight = room("window", { ambient: "twilight" });
    expect([10.1, 13.9, 14.1].map((x) => twilight.at(x, 19.5))).toEqual(["dim", "dim", "darkness"]);
    const night = room("window", { ambient: "night" });
    expect(night.at(10.5, 19.5)).toBe("darkness");
    expect(night.lighting.lights).toEqual([]);
  });

  test.each(["closed", "secret"] as const)("nothing enters: %s", (kind) => {
    const { at, lighting } = room(kind);
    expect(at(10.5, 19.5)).toBe("darkness");
    expect(lighting.lights).toEqual([]);
  });

  test("it comes from the whole width of an opening", () => {
    const { at } = room("window", { holes: [["window", [10, 12], [10, 24]]] }); // prettier-ignore
    for (let y = 12; y <= 24; y += 0.1) expect(at(13.8, y)).toBe("bright");
    // A pillar hides the middle of the window, and the sides light what is behind it.
    const pillar = room("window", {
      walls: [closed(ROOM), closed(box(10.5, 19.4, 0.2, 0.2))],
      holes: [["window", [10, 18], [10, 21]]],
    });
    expect(pillar.at(13, 19.5)).toBe("bright");
  });

  test("an opening between two rooms does not make it, but lets it go on", () => {
    const rooms = (...holes: Hole[]) =>
      build({
        walls: [closed(box(10, 10, 3, 20)), closed(box(13, 10, 17, 20))],
        zones: [box(10, 10, 3, 20), box(13, 10, 17, 20)],
        holes,
      });
    const inner: [XY, XY] = [[13, 19], [13, 20]]; // prettier-ignore
    expect(rooms(["open", ...inner]).lighting.lights).toEqual([]);
    expect(rooms(["window", ...LEFT], ["open", ...inner]).at(13.5, 19.5)).toBe("bright");
    expect(rooms(["window", ...LEFT], ["open", ...inner]).at(17, 19.5)).toBe("dim");
    expect(rooms(["window", ...LEFT], ["closed", ...inner]).at(13.5, 19.5)).toBe("darkness");
  });

  test.each([-0.4, -0.1, 0.1, 0.4])("the edge of the zone can be off the wall by %d", (off) => {
    const { at } = room("window", { zones: [box(10 - off, 10 - off, 20 + 2 * off, 20 + 2 * off)] });
    expect(at(13.9, 19.5)).toBe("bright");
    expect(at(17.9, 19.5)).toBe("dim");
  });

  test("the zones of two rooms can leave the wall between them out", () => {
    const { lighting } = build({
      walls: [closed(ROOM), [[20, 10], [20, 30]]], // prettier-ignore
      zones: [box(10, 10, 9.7, 20), box(20.3, 10, 9.7, 20)],
      holes: [["open", [20, 19], [20, 20]]],
    });
    expect(lighting.lights).toEqual([]);
  });

  test("an inner door does not face the outside through another wall", () => {
    const { lighting } = room("open", {
      walls: [closed(ROOM), [[10.4, 10], [10.4, 30]]], // prettier-ignore
      holes: [["open", [10.4, 19], [10.4, 20]]],
    });
    expect(lighting.lights).toEqual([]);
  });

  test("two windows in a corner light the corner", () => {
    const { at } = room("window", {
      holes: [
        ["window", [10, 10], [10, 11]],
        ["window", [10, 10], [11, 10]],
      ],
    });
    expect(at(10.1, 10.1)).toBe("bright");
    expect(at(12.5, 12.5)).toBe("bright");
    expect(at(15, 15)).toBe("dim");
  });

  test("a wall that ends in the middle of a window does not stop it", () => {
    const wall: XY[] = [[10, 19.5], [30, 19.5]]; // prettier-ignore
    const { at } = room("window", { walls: [closed(ROOM), wall] });
    expect(at(12, 19)).toBe("bright");
    expect(at(12, 20)).toBe("bright");
  });

  test("an opening on the edge of the map faces the outside", () => {
    const { at } = build({
      walls: [closed(box(0, 0, SIDE, SIDE))],
      zones: [box(0, 0, SIDE, SIDE)],
      holes: [["window", [0, 19], [0, 20]]],
    });
    expect(at(3, 19.5)).toBe("bright");
    expect(at(9, 19.5)).toBe("darkness");
  });

  test("openings outdoors change nothing", () => {
    const { lighting, at } = room("window", { holes: [["open", [5, 5], [5, 6]]], walls: [[[5, 2], [5, 9]]] }); // prettier-ignore
    expect(lighting.lights).toEqual([]);
    expect(at(6, 5.5)).toBe("bright");
  });

  test("a courtyard lights the rooms around it", () => {
    const yard = box(18, 18, 4, 4);
    const { at } = build({
      walls: [closed(ROOM), closed(yard)],
      zones: [box(10, 10, 20, 8), box(10, 22, 20, 8), box(10, 18, 8, 4), box(22, 18, 8, 4)],
      holes: [["window", [18, 19], [18, 20]]],
    });
    expect(at(20, 20)).toBe("bright");
    expect(at(15, 19.5)).toBe("bright");
    expect(at(11, 19.5)).toBe("dim");
    expect(at(25, 19.5)).toBe("darkness");
  });

  test("it shines only inwards", () => {
    const canopy = box(5, 10, 3, 20);
    const { at } = room("window", { zones: [ROOM, canopy] });
    expect(at(7, 19.5)).toBe("darkness");
    expect(at(9, 19.5)).toBe("bright");
  });

  test("it has no color, and a slanted wall is like any other", () => {
    const tilt = ([x, y]: XY): XY => [20 + (x - y) * 0.6, 2 + (x + y) * 0.45];
    const house = box(2, 2, 24, 24).map(tilt);
    const { at, lighting } = build({
      walls: [closed(house)],
      zones: [house],
      holes: [["window", tilt([2, 12]), tilt([2, 14])]],
    });
    expect(at(...tilt([4, 13]))).toBe("bright");
    expect(new Set(lighting.lights.map(({ light }) => light.color))).toEqual(new Set(["#ffffff"]));
  });

  test("the areas to draw and the answers about points agree", () => {
    const { lighting } = room("window", {
      walls: [closed(ROOM), closed(box(13, 17, 1, 1)), [[15, 20], [18, 24]]], // prettier-ignore
      holes: [
        ["window", [10, 16], [10, 19]],
        ["open", [14, 10], [15, 10]],
      ],
    });
    const count = { darkness: 0, dim: 0, bright: 0 };
    for (let x = 101.3; x < 300; x += 1.7) {
      for (let y = 101.3; y < 300; y += 1.7) {
        // Away from the borders of the areas, which stand for circles.
        const around: Point[] = [[x, y], [x + 0.3, y], [x - 0.3, y], [x, y + 0.3], [x, y - 0.3]]; // prettier-ignore
        const isIn = (area: "bright" | "lit") =>
          around.map((p) => lighting.lights.some((light) => pointInPolygon(p, light[area])));
        const [bright, lit] = [isIn("bright"), isIn("lit")];
        if (new Set(bright).size > 1 || new Set(lit).size > 1) continue;
        const level = lightLevelAt(lighting, [x, y]);
        expect(level, `${x},${y}`).toBe(bright[0] ? "bright" : lit[0] ? "dim" : "darkness");
        count[level]++;
      }
    }
    expect(Math.min(...Object.values(count))).toBeGreaterThan(300);
  });
});
