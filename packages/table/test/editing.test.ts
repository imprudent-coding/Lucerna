import { distance, pointSegmentDistance, prepareObstacles, segment } from "@lucerna/engine";
import {
  isOnWall,
  listSegments,
  parseEntity,
  sceneSchema,
  type Opening,
  type Point,
  type Scene,
} from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import {
  addRoom,
  addWall,
  deleteElements,
  deleteSegment,
  insertOpening,
  joinWalls,
  moveCorner,
  moveElements,
  removedOpenings,
  resizeOpening,
  slideOpening,
  snapPoint,
  splitWall,
} from "../src/index.ts";
import { door, emptyScene, randomEdit, sides, wall } from "./editing-fixtures.ts";
import { makeRandom } from "./random-commands.ts";

function ids() {
  let count = 0;
  return () => `n${++count}`;
}
const make = (fields: Partial<Scene>): Scene => ({ ...emptyScene(), ...fields });
const pointsOf = ({ walls }: Scene) => walls.map(({ points }) => points);
const endsOf = ({ openings }: Scene) => openings.map(({ from, to }) => [from, to]);

/** Two walls that share the corner at 300, 100, a third one there, and a door on each of the first. */
const corner = () =>
  make({
    walls: [
      wall("w1", [100, 100], [300, 100]),
      wall("w2", [300, 100], [300, 300], [500, 300]),
      wall("w3", [300, 100], [500, 50]),
      wall("far", [600, 100], [600, 500]),
    ],
    openings: [
      door("d1", [180, 100], [220, 100]),
      door("d2", [300, 220], [300, 180]),
      door("d3", [600, 200], [600, 240]),
    ],
  });

/** Each end that was along another wall still is, except the one that was dragged. Returns how many. */
function expectAttached(before: Scene, after: Scene, dragged?: Point): number {
  let count = 0;
  const [old, now] = [sides(before.walls), sides(after.walls)];
  expect(now).toHaveLength(old.length);
  const gap = (point: Point, [a, b]: [Point, Point]) =>
    pointSegmentDistance(point[0], point[1], segment(a, b));
  for (const [index, wallBefore] of before.walls.entries()) {
    for (const [at, point] of wallBefore.points.entries()) {
      if (dragged && distance(point, dragged) < 1e-6) continue;
      for (const [host, side] of old.entries()) {
        if (gap(point, side) > 1e-6) continue;
        const end = after.walls[index]?.points[at];
        const hostNow = now[host];
        if (!end || !hostNow) throw new Error("A wall is missing");
        expect(gap(end, hostNow)).toBeLessThan(2e-6);
        count++;
      }
    }
  }
  return count;
}

describe("moving a corner", () => {
  test("moves every wall joined there, with the openings on those pieces", () => {
    const before = corner();
    const after = moveCorner(before, [300, 100], [500, 100]);
    expect(pointsOf(after)).toEqual([
      [[100, 100], [500, 100]],
      [[500, 100], [300, 300], [500, 300]],
      [[500, 100], [500, 50]],
      [[600, 100], [600, 500]],
    ]); // prettier-ignore
    // Same width, and still in the middle.
    expect(after.openings[0]).toMatchObject({ from: [280, 100], to: [320, 100] });
    const [, d2] = after.openings;
    expect(d2 && distance(d2.from, d2.to)).toBeCloseTo(40);
    expect(d2 && (d2.from[0] + d2.to[0]) / 2).toBeCloseTo(400);
    // It still goes the same way.
    expect(d2 && d2.from[1] > d2.to[1]).toBe(true);
    expect(after.openings[2]).toBe(before.openings[2]);
    expect(after.walls[3]).toBe(before.walls[3]);
  });

  test("keeps several openings apart when the wall gets short, then makes them smaller", () => {
    const scene = make({
      walls: [wall("w", [0, 100], [400, 100])],
      openings: [door("a", [0, 100], [50, 100]), door("b", [60, 100], [110, 100])],
    });
    const short = endsOf(moveCorner(scene, [400, 100], [120, 100])).flat();
    expect(short.map(([x]) => x)).toEqual([0, 50, 50, 100]);
    const shorter = endsOf(moveCorner(scene, [400, 100], [40, 100])).flat();
    expect(shorter.map(([x]) => x)).toEqual([0, 20, 20, 40]);
  });

  test("makes an opening smaller only by what is missing", () => {
    const shortened = (length: number, width: number, to: number) =>
      moveCorner(
        make({
          walls: [wall("w", [0, 100], [length, 100])],
          openings: [door("d", [200, 100], [200 + width, 100])],
        }),
        [length, 100],
        [to, 100],
      ).openings;
    expect(shortened(700, 50, 49)).toMatchObject([{ from: [0, 100], to: [49, 100] }]);
    expect(shortened(800, 70, 56)).toMatchObject([{ from: [0, 100], to: [56, 100] }]);
    expect(shortened(800, 70, 3)).toEqual([]);
  });

  test("takes along a wall that ends on one of its walls, and what ends on that", () => {
    const scene = make({
      walls: [
        wall("w", [100, 100], [500, 100]),
        wall("t", [300, 100], [300, 300]),
        wall("on t", [300, 200], [400, 200]),
      ],
    });
    // The end at 300 is still on the wall when this only gets longer.
    expect(moveCorner(scene, [500, 100], [600, 100]).walls.slice(1)).toEqual(scene.walls.slice(1));
    expect(pointsOf(moveCorner(scene, [500, 100], [500, 200])).slice(1)).toEqual([
      [[300, 150], [300, 300]],
      [[300, 200], [400, 200]],
    ]); // prettier-ignore
    expect(pointsOf(moveCorner(scene, [300, 300], [400, 300])).slice(1)).toEqual([
      [[300, 100], [400, 300]],
      [[350, 200], [400, 200]],
    ]); // prettier-ignore
  });

  test("onto the next corner takes the wall away with its opening", () => {
    const after = moveCorner(corner(), [100, 100], [300, 100]);
    expect(after.walls.map(({ id }) => id)).toEqual(["w2", "w3", "far"]);
    expect(after.openings.map(({ id }) => id)).toEqual(["d2", "d3"]);
  });

  test("keeps it inside the image", () => {
    const after = moveCorner(corner(), [300, 100], [-50, 900]);
    expect(after.walls[0]?.points[1]).toEqual([0, 600]);
  });
});

describe("whole elements", () => {
  test("a wall takes its doors along, and the others come apart or follow", () => {
    const apart = moveElements(corner(), new Set(["w1"]), [0, 50], { stretch: false });
    expect(pointsOf(apart).slice(0, 2)).toEqual([[[100, 150], [300, 150]], [[300, 100], [300, 300], [500, 300]]]); // prettier-ignore
    expect(endsOf(apart).slice(0, 2)).toEqual([[[180, 150], [220, 150]], [[300, 220], [300, 180]]]); // prettier-ignore
    const joined = moveElements(corner(), new Set(["w1"]), [0, 50], { stretch: true });
    expect(joined.walls[1]?.points[0]).toEqual([300, 150]);
    expect(joined.walls[2]?.points[0]).toEqual([300, 150]);
  });

  test("walls that end along one that moves follow it, along the one that stays if they end on both", () => {
    const scene = make({
      walls: [
        wall("w", [100, 100], [500, 100]),
        wall("t", [300, 100], [300, 300]),
        wall("other", [400, 50], [400, 300]),
        wall("on both", [400, 100], [450, 300]),
      ],
    });
    const move = (stretch: boolean) =>
      pointsOf(moveElements(scene, new Set(["w"]), [0, -30], { stretch })).map(([first]) => first);
    expect(move(true)).toEqual([[100, 70], [300, 70], [400, 50], [400, 70]]); // prettier-ignore
    expect(move(false)).toEqual([[100, 70], [300, 100], [400, 50], [400, 100]]); // prettier-ignore
  });

  test("walls joined within a rounding error still move together", () => {
    const random = makeRandom(1);
    const at = (): Point => [50 + random.next() * 700, 100 + random.next() * 400];
    for (let run = 0; run < 2_000; run++) {
      const before = make({ walls: [wall("w", at(), at())] });
      const snapped = snapPoint(before, at(), { distance: 999, zoom: 1 });
      if (snapped.to !== "wall") continue;
      const joined = addWall(before, [snapped.point, at()], "v");
      const split = splitWall(joined, "w", snapped.point, ids());
      const after = moveElements(split, new Set(["w"]), [0, -30], { stretch: true });
      const [w, v, half] = after.walls;
      expect(after.walls).toHaveLength(3);
      for (const end of [v?.points[0], half?.points[0]]) expect(end).toEqual(w?.points.at(-1));
    }
  });

  test("no wall that ended on another comes off it, whatever moves", () => {
    let attached = 0;
    for (let seed = 0; seed < 300; seed++) {
      const random = makeRandom(seed);
      const at = (): Point => [200 + random.next() * 400, 150 + random.next() * 300];
      const along = ([a, b]: Point[]): Point => {
        const t = 0.1 + random.next() * 0.8;
        return a && b ? [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] : [0, 0];
      };
      const lines: Point[][] = [[at(), at()]];
      const onto = [0];
      for (let next = 1; next < 8; next++) {
        const other = Math.floor(random.next() * next);
        lines.push([along(lines[other] ?? []), at()]);
        onto.push(other);
      }
      const scene = make({ walls: lines.map((points, i) => wall(`w${i}`, ...points)) });
      const moved = Math.floor(random.next() * 8);
      const by: Point = [random.next() * 200 - 100, random.next() * 200 - 100];
      const end = lines[moved]?.[1] ?? [0, 0];
      const after = random.chance(0.5)
        ? moveElements(scene, new Set([`w${moved}`]), by, { stretch: true })
        : moveCorner(scene, end, [end[0] + by[0], end[1] + by[1]]);
      for (const [index, other] of onto.entries()) {
        // One that is moved leaves the wall it ended on.
        if (index === 0 || index === moved) continue;
        const [start] = after.walls[index]?.points ?? [];
        const [a, b] = after.walls[other]?.points ?? [];
        if (!start || !a || !b) throw new Error("A wall is missing");
        expect(pointSegmentDistance(start[0], start[1], segment(a, b))).toBeLessThan(1e-6);
        attached++;
      }
    }
    expect(attached).toBeGreaterThan(1_000);
  });

  test("walls that end on each other stay joined when both ends of one move", () => {
    const scene = make({
      walls: [
        wall("room", [200, 150], [500, 150], [500, 450], [200, 450], [200, 150]),
        wall("a", [500, 300], [200, 400]),
        wall("b", [200, 300], [350, 350]),
        wall("c", [275, 325], [275, 150]),
      ],
    });
    const after = moveCorner(scene, [200, 450], [120, 450]);
    expectAttached(scene, after, [200, 450]);
    expect(after.walls[3]?.points[1]).toEqual([275, 150]);
  });

  test("walls with both ends on others never come off, in any order and also in a circle", () => {
    let attached = 0;
    for (let seed = 0; seed < 1_000; seed++) {
      const random = makeRandom(seed);
      const room: Point[] = [[200, 150], [500, 150], [500, 450], [200, 450], [200, 150]]; // prettier-ignore
      const walls = [wall("room", ...room)];
      if (random.chance(0.3)) {
        // Each ends on the next one.
        walls.push(
          wall("p1", [200, 250], [400, 250]),
          wall("p2", [400, 150], [400, 380]),
          wall("p3", [500, 380], [300, 380]),
          wall("p4", [300, 450], [300, 250]),
        );
        const spin = [[1, 1, [400, 250]], [2, 1, [400, 380]], [3, 1, [300, 380]], [4, 1, [300, 250]]] as const; // prettier-ignore
        for (const [index, end, point] of spin) expect(walls[index]?.points[end]).toEqual(point);
      }
      const on = (): Point => {
        const [a, b]: [Point, Point] = random.pick(sides(walls), [[200, 150], [500, 150]]); // prettier-ignore
        const t = 0.1 + random.next() * 0.8;
        return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
      };
      for (let index = 0; index < 6; index++) walls.push(wall(`w${index}`, on(), on()));
      const scene = make({ walls: walls.filter(({ points: [a, b] }) => a && b && distance(a, b) > 20) }); // prettier-ignore
      const by: Point = [random.next() * 160 - 80, random.next() * 160 - 80];
      const corner: Point = random.pick<Point>(room, [200, 150]);
      if (random.chance(0.5)) {
        const after = moveCorner(scene, corner, [corner[0] + by[0], corner[1] + by[1]]);
        attached += expectAttached(scene, after, corner);
      } else {
        const after = moveElements(scene, new Set(["room"]), by, { stretch: true });
        attached += expectAttached(scene, after);
      }
    }
    expect(attached).toBeGreaterThan(5_000);
  });

  test("they move together only as far as all are inside the image", () => {
    const light = { id: "l", position: [700, 590] as Point, bright: 1, dim: 1, color: "#ffffff" };
    const scene = { ...corner(), lights: [light] };
    const after = moveElements(scene, new Set(["w1", "l"]), [300, 50], { stretch: false });
    expect(after.lights[0]?.position).toEqual([800, 600]);
    expect(after.walls[0]?.points).toEqual([[200, 110], [400, 110]]); // prettier-ignore
  });

  test("a door alone slides along its wall, also two next to each other", () => {
    const scene = make({
      walls: [wall("w", [0, 100], [400, 100])],
      openings: [door("a", [0, 100], [50, 100]), door("b", [50, 100], [100, 100])],
    });
    const after = moveElements(scene, new Set(["a", "b"]), [30, 80], { stretch: false });
    expect(endsOf(after)).toEqual([[[30, 100], [80, 100]], [[80, 100], [130, 100]]]); // prettier-ignore
  });

  test("deleting a wall deletes the openings on it, unless another wall is there", () => {
    const after = deleteElements(corner(), new Set(["w1", "d3"]));
    expect(after.walls.map(({ id }) => id)).toEqual(["w2", "w3", "far"]);
    expect(after.openings.map(({ id }) => id)).toEqual(["d2"]);
    const doubled = { ...corner(), walls: [...corner().walls, wall("same", [0, 100], [400, 100])] };
    expect(deleteElements(doubled, new Set(["w1"])).openings).toHaveLength(3);
  });

  test("the window can tell which openings went away", () => {
    const before = corner();
    const after = deleteElements(before, new Set(["w1", "d3"]));
    expect(removedOpenings(before, after).map(({ id }) => id)).toEqual(["d1", "d3"]);
    expect(removedOpenings(before, before)).toEqual([]);
  });

  test("an opening that was already off the walls stays", () => {
    const loose = door("loose", [20, 400], [60, 400]);
    const scene = { ...corner(), openings: [loose] };
    expect(deleteElements(scene, new Set(["w1"])).openings).toEqual([loose]);
    expect(moveCorner(scene, [300, 100], [310, 100]).openings).toEqual([loose]);
  });
});

describe("dividing and joining", () => {
  test("a wall is divided at the nearest place, and the two parts stay joined", () => {
    const after = splitWall(corner(), "w2", [305, 250], ids());
    expect(after.walls[1]).toEqual(wall("w2", [300, 100], [300, 250]));
    expect(after.walls.at(-1)).toEqual(wall("n1", [300, 250], [300, 300], [500, 300]));
    expect(after.openings).toEqual(corner().openings);
  });

  test("an opening is never divided", () => {
    const after = splitWall(corner(), "w1", [215, 100], ids());
    expect(after.walls[0]?.points).toEqual([[100, 100], [220, 100]]); // prettier-ignore
    const full = make({
      walls: [wall("w", [0, 100], [50, 100])],
      openings: [door("a", [0, 100], [50, 100])],
    });
    expect(splitWall(full, "w", [20, 100], ids())).toBe(full);
  });

  test("there is nothing to divide at the ends", () => {
    const scene = corner();
    expect(splitWall(scene, "w1", [90, 100], ids())).toBe(scene);
    expect(splitWall(scene, "w2", [300, 300], ids()).walls).toHaveLength(5);
  });

  test("deleting one piece leaves two walls, or opens a closed one", () => {
    const after = deleteSegment(corner(), "w2", 0, ids());
    expect(after.walls[1]?.points).toEqual([[300, 300], [500, 300]]); // prettier-ignore
    expect(after.openings.map(({ id }) => id)).toEqual(["d1", "d3"]);
    const long = make({ walls: [wall("w", [0, 0], [9, 0], [9, 9], [20, 9])] });
    expect(pointsOf(deleteSegment(long, "w", 1, ids()))).toEqual([[[0, 0], [9, 0]], [[9, 9], [20, 9]]]); // prettier-ignore
    const closed = make({ walls: [wall("w", [0, 0], [9, 0], [9, 9], [0, 0])] });
    expect(pointsOf(deleteSegment(closed, "w", 1, ids()))).toEqual([
      [
        [9, 9],
        [0, 0],
        [9, 0],
      ],
    ]);
    expect(deleteSegment(closed, "w", 3, ids())).toBe(closed);
  });

  test("walls with a common end become one, whatever way they were drawn", () => {
    const scene = make({
      walls: [
        wall("a", [0, 0], [10, 0]),
        wall("b", [50, 50], [20, 0]),
        wall("c", [20, 0], [10, 0]),
        wall("d", [90, 90], [99, 99]),
      ],
    });
    const after = joinWalls(scene, new Set(["a", "b", "c", "d"]));
    expect(after.walls.map(({ id }) => id).sort()).toEqual(["a", "d"]);
    expect(after.walls[0]?.points).toHaveLength(4);
    expect(joinWalls(scene, new Set(["a", "d"]))).toBe(scene);
  });
});

describe("openings", () => {
  const width = 50;
  const opening = { id: "new", type: "window" } as const;
  const insert = (scene: Scene, point: Point, wide = width) =>
    insertOpening(scene, point, { opening, width: wide, reach: 10 });
  const added = (scene: Scene, point: Point): Opening | undefined => {
    const result = insert(scene, point);
    return result.ok ? result.scene.openings.at(-1) : undefined;
  };

  test("one is centered on the point, or moved aside to fit", () => {
    expect(added(corner(), [150, 105])).toEqual({ ...opening, from: [125, 100], to: [175, 100] });
    expect(added(corner(), [105, 100])).toMatchObject({ from: [100, 100], to: [150, 100] });
    expect(added(corner(), [229, 100])).toMatchObject({ from: [220, 100], to: [270, 100] });
    // At the corner it takes the wall where there is room.
    const narrow = { ...corner(), openings: [door("d", [100, 100], [290, 100])] };
    expect(added(narrow, [300, 100])).toMatchObject({ from: [300, 100], to: [300, 150] });
  });

  test("none is added off the walls, over another, or without room", () => {
    expect(insert(corner(), [150, 111])).toEqual({ ok: false, reason: "no_wall" });
    expect(insert(corner(), [200, 100])).toEqual({ ok: false, reason: "taken" });
    expect(insert(corner(), [150, 100], 81)).toEqual({ ok: false, reason: "too_narrow" });
  });

  test("one slides and changes width up to the next one or the end of the wall", () => {
    const first = insert(corner(), [150, 100]);
    if (!first.ok) throw new Error("There is room");
    const endsAfter = (scene: Scene) => scene.openings.find(({ id }) => id === "new");
    const move = (x: number) => endsAfter(slideOpening(first.scene, "new", [x, 0]));
    expect(move(170)).toMatchObject({ from: [130, 100], to: [180, 100] });
    expect(move(999)).toMatchObject({ from: [250, 100], to: [300, 100] });
    const resize = (end: "from" | "to", x: number) =>
      endsAfter(resizeOpening(first.scene, "new", end, [x, 7]));
    expect(resize("to", 999)).toMatchObject({ from: [125, 100], to: [180, 100] });
    expect(resize("to", 0)).toMatchObject({ from: [125, 100], to: [129, 100] });
    expect(resize("from", 0)).toMatchObject({ from: [100, 100], to: [175, 100] });
    // This one was drawn from the bottom up.
    const up = resizeOpening(corner(), "d2", "from", [300, 250]).openings[1];
    expect(up).toMatchObject({ from: [300, 250], to: [300, 180] });
  });
});

describe("a room", () => {
  test("is four walls", () => {
    const after = addRoom(make({}), [200, 300], [50, 100], ids());
    expect(after.walls).toHaveLength(4);
    expect(addRoom(after, [50, 100], [200, 300], ids())).toBe(after);
    expect(addRoom(after, [50, 100], [53, 300], ids())).toBe(after);
  });

  test("uses the walls of the one beside it", () => {
    const one = addRoom(make({}), [100, 100], [200, 200], ids());
    const two = addRoom(one, [200, 50], [300, 200], ids());
    // The side in common is there already from 100 to 200.
    expect(two.walls.slice(4).map(({ points }) => points)).toEqual([
      [[200, 50], [300, 50]],
      [[300, 50], [300, 200]],
      [[300, 200], [200, 200]],
      [[200, 100], [200, 50]],
    ]); // prettier-ignore
  });

  test("closes against walls that are not exactly in place", () => {
    const scene = make({ walls: [wall("w", [50, 101], [400, 102])] });
    const after = addRoom(scene, [100, 100], [300, 200], ids());
    expect(after.walls).toHaveLength(4);
    const { segments } = prepareObstacles({ ...after, openings: [] });
    const [w, ...others] = segments;
    if (!w) throw new Error("No walls");
    const atTop = others.flatMap((s) => [[s.ax, s.ay], [s.bx, s.by]] as Point[]).filter(([, y]) => y < 150); // prettier-ignore
    expect(atTop).toHaveLength(2);
    for (const [x, y] of atTop) expect(y).toBeCloseTo(101 + (x - 50) / 350, 9);
  });

  test("any number of them on a grid leaves no side open and no wall twice", () => {
    for (let seed = 0; seed < 100; seed++) {
      const { next } = makeRandom(seed);
      const at = (squares: number) => Math.floor(next() * (squares + 1)) * 50;
      let scene = make({});
      const newId = ids();
      for (let room = 0; room < 12; room++) {
        const [x0, y0, x1, y1] = [at(16), at(12), at(16), at(12)];
        scene = addRoom(scene, [x0, y0], [x1, y1], newId);
        if (x0 === x1 || y0 === y1) continue;
        const walls = listSegments(scene.walls);
        const corners: Point[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]; // prettier-ignore
        for (const [a, b] of sides([wall("", ...corners)])) {
          expect(isOnWall(door("", a, b), walls)).toBe(true);
        }
      }
      // Each half square of wall is there once.
      const pieces = sides(scene.walls).flatMap(([a, b]) => {
        const steps = distance(a, b) / 50;
        return Array.from({ length: steps }, (_, i) => String([a[0] + ((i + 0.5) * (b[0] - a[0])) / steps, a[1] + ((i + 0.5) * (b[1] - a[1])) / steps])); // prettier-ignore
      });
      expect(new Set(pieces).size).toBe(pieces.length);
    }
  });
});

describe("snapping", () => {
  const scene = make({
    grid: { size: 70, offsetX: 3, offsetY: -4 },
    walls: [wall("w", [100, 103], [400, 103])],
  });
  const snap = (point: Point, options = {}) => snapPoint(scene, point, { distance: 10, zoom: 1, ...options }); // prettier-ignore

  test.each<[string, Point, Point, string | null]>([
    ["a corner before all the rest", [95, 97], [100, 103], "corner"],
    ["a wall", [163, 108], [163, 103], "wall"],
    ["a wall, where the grid crosses it", [215, 108], [213, 103], "wall"],
    ["a wall, where a half square crosses it", [180, 108], [178, 103], "wall"],
    ["the grid", [209, 282], [213, 276], "grid"],
    ["half a square", [250, 308], [248, 311], "half"],
    ["nothing", [230, 290], [230, 290], null],
    ["the edge of the image", [820, -5], [800, 0], null],
  ])("goes to %s", (_, point, expected, to) => {
    expect(snap(point)).toEqual({ point: expected, to });
  });

  test("the distance is on the screen", () => {
    expect(snap([95, 97], { zoom: 2 }).to).toBe(null);
    expect(snap([80, 90], { zoom: 0.4 }).to).toBe("corner");
  });

  test("what is being moved does not attract itself", () => {
    expect(snap([95, 97], { movingCorner: [100, 103] }).to).toBe(null);
    expect(snap([170, 108], { movingWalls: new Set(["w"]) }).to).not.toBe("wall");
  });
});

test("the pen adds nothing without length, and stays inside the image", () => {
  const scene = make({});
  expect(addWall(scene, [[5, 5], [5, 5]], "w")).toBe(scene); // prettier-ignore
  expect(pointsOf(addWall(scene, [[5, 5], [5, 5], [-9, 5]], "w"))).toEqual([[[5, 5], [0, 5]]]); // prettier-ignore
});

test.each(Array.from({ length: 40 }, (_, seed) => seed))(
  "any sequence of edits leaves a valid scene, every opening on a wall and the old scene as it was, seed %i",
  (seed) => {
    const random = makeRandom(seed);
    const newId = ids();
    let scene = make({});
    for (let step = 0; step < 150; step++) {
      const copy = JSON.stringify(scene);
      const after = randomEdit(scene, random, newId);
      expect(JSON.stringify(scene)).toBe(copy);
      const result = parseEntity(sceneSchema, after);
      expect(result).toMatchObject({ ok: true });
      const segments = listSegments(after.walls);
      expect(after.openings.filter((opening) => !isOnWall(opening, segments))).toEqual([]);
      scene = after;
    }
    expect(scene.walls.length).toBeGreaterThan(0);
  },
);
