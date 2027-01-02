import { tableStateSchema, type Point, type TableState } from "@lucerna/schema";
import { expect, test } from "vitest";
import { Game } from "./fixtures.ts";
import { makeRandom, type Random } from "./random-commands.ts";
import { at, roomsState } from "./rooms.ts";

// What is in sight, worked out again with a ray for each place and no code of the program. Answers are
// numbers: 1 is yes, 0 is no, and 0.5 is too close to an edge to tell. So "and" is `min` and "or" is `max`.

const MARGIN = 0.5;
const GRID = 100;
const [WIDTH, HEIGHT] = [800, 600];
type Segment = readonly [Point, Point];
interface Circle {
  readonly position: Point;
  readonly radius: number;
}
interface Truth {
  readonly blocking: readonly Segment[];
  readonly lights: readonly Circle[];
  readonly daylight: readonly Daylight[];
  readonly zone: Box | undefined;
  readonly isNight: boolean;
  readonly watchers: readonly Circle[];
  readonly cover: Box | undefined;
}
/** One of the places of an opening from which daylight enters. `inside` is beside it, half a square away. */
interface Daylight extends Circle {
  readonly opening: Segment;
  readonly inside: Point;
  /** Whether that is indoors and the other side is not. */
  readonly enters: number;
}
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const side = ([px, py]: Point, [[ax, ay], [bx, by]]: Segment) =>
  ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) / Math.hypot(bx - ax, by - ay);

/** Whether a line crosses a wall, from how far the ends of each are from the other. */
function crosses(line: Segment, wall: Segment): number {
  const [a, b] = [side(wall[0], line), side(wall[1], line)];
  if (isApart(a, b)) return 0;
  const [c, d] = [side(line[0], wall), side(line[1], wall)];
  if (isApart(c, d)) return 0;
  return isApart(a, -b) && isApart(c, -d) ? 1 : 0.5;
}

/** On the same side of a line, and not too close to it. */
const isApart = (p: number, q: number) =>
  (p > MARGIN && q > MARGIN) || (p < -MARGIN && q < -MARGIN);

const isClear = (from: Point, to: Point, blocking: readonly Segment[]) =>
  Math.hypot(to[0] - from[0], to[1] - from[1]) < 1
    ? 0.5
    : 1 - Math.max(0, ...blocking.map((wall) => crosses([from, to], wall)));

function isWithin([x, y]: Point, { position, radius }: Circle): number {
  if (radius === 0) return 0;
  const beyond = Math.hypot(x - position[0], y - position[1]) - radius;
  // A circle has been a polygon when it fills the cells.
  return Math.abs(beyond) < radius / 100 ? 0.5 : Number(beyond < 0);
}

/** On the side of the opening where the daylight goes. */
function isBeyond(point: Point, { opening, inside }: Daylight): number {
  const across = side(point, opening) * Math.sign(side(inside, opening));
  return Math.abs(across) <= MARGIN ? 0.5 : Number(across > 0);
}

/** From both ends of an opening, and from the middle if it is as wide as two squares. */
function daylightAt(opening: Segment, zone: Box | undefined): Daylight[] {
  const [[ax, ay], [bx, by]] = opening;
  const width = Math.hypot(bx - ax, by - ay);
  const [x, y] = [(bx - ax) / width, (by - ay) / width];
  const count = width < 1.5 * GRID ? 2 : 3;
  return Array.from({ length: count }, (_, i): Point => {
    const along = 5 + (i / (count - 1)) * (width - 10);
    return [ax + x * along, ay + y * along];
  }).flatMap((position) =>
    [GRID / 2, -GRID / 2].map((beside): Daylight => {
      const inside: Point = [position[0] - y * beside, position[1] + x * beside];
      const outside: Point = [position[0] + y * beside, position[1] - x * beside];
      const enters = Math.min(isInside(inside, zone, MARGIN), 1 - isInside(outside, zone, MARGIN));
      return { position, radius: 8 * GRID, opening, inside, enters };
    }),
  );
}

function isInside([x, y]: Point, box: Box | undefined, margin: number): number {
  if (!box) return 0;
  const depth = Math.min(x - box.x, box.x + box.width - x, y - box.y, box.y + box.height - y);
  return Math.abs(depth) <= margin ? 0.5 : Number(depth > 0);
}

function isSeen(point: Point, truth: Truth, coverMargin: number): number {
  const { blocking, lights, daylight, zone, isNight, watchers, cover } = truth;
  const light = Math.max(
    isNight ? 0 : 1 - isInside(point, zone, MARGIN),
    ...lights.map((l) => Math.min(isWithin(point, l), isClear(l.position, point, blocking))),
    ...daylight.map((l) =>
      Math.min(
        isNight ? 0 : l.enters,
        isWithin(point, l),
        isBeyond(point, l),
        isClear(l.position, point, blocking),
      ),
    ),
  );
  const seen = watchers.map((watcher) =>
    Math.min(isClear(watcher.position, point, blocking), Math.max(light, isWithin(point, watcher))),
  );
  // Beyond the image there is nothing to see.
  const isOnMap = isInside(point, { x: 0, y: 0, width: WIDTH, height: HEIGHT }, MARGIN);
  return Math.min(isOnMap, Math.max(0, ...seen), 1 - isInside(point, cover, coverMargin));
}

function randomTable(random: Random): { state: TableState; truth: Truth } {
  const between = (from: number, to: number) => from + random.next() * (to - from);
  const place = (): Point => [between(60, WIDTH - 60), between(60, HEIGHT - 60)];
  const along = ([a, b]: Segment, t: number): Point => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
  ];
  const blocking: Segment[] = [];
  const passable: Segment[] = [];
  const walls: object[] = [];
  const openings: object[] = [];
  for (let i = 0; i < 7; i++) {
    const from = place();
    const angle = between(0, Math.PI * 2);
    const length = between(120, 350);
    const x = from[0] + Math.cos(angle) * length;
    const y = from[1] + Math.sin(angle) * length;
    const to: Point = [Math.min(WIDTH, Math.max(0, x)), Math.min(HEIGHT, Math.max(0, y))];
    const wall: Segment = [from, to];
    walls.push({ id: `w${i}`, points: wall });
    const [start, end] = [along(wall, 0.3), along(wall, 0.7)];
    const kind = random.pick(["closed", "open", "window", "secret", "none", "none"], "none");
    if (kind === "none") {
      blocking.push(wall);
      continue;
    }
    blocking.push([wall[0], start], [end, wall[1]]);
    (kind === "closed" || kind === "secret" ? blocking : passable).push([start, end]);
    const type =
      kind === "window"
        ? { type: "window" }
        : kind === "secret"
          ? { type: "secret_door", state: "closed" }
          : { type: "door", state: kind };
    openings.push({ id: `o${i}`, from: start, to: end, ...type });
  }
  const isNight = random.chance(0.5);
  const sources = Array.from({ length: 2 }, () => ({ position: place(), bright: 1, dim: between(0, 2) })); // prettier-ignore
  const box = (): Box => ({ x: between(0, 400), y: between(0, 300), width: 300, height: 250 });
  const zone = random.chance(0.5) ? box() : undefined;
  const cover = random.chance(0.3) ? box() : undefined;

  const state = structuredClone(roomsState());
  const [hero, , orc] = state.creatures;
  const [scene] = state.scenes;
  const creatures: object[] = [];
  const tokens: object[] = [];
  const watchers: Circle[] = [];
  const add = (id: string, from: object | undefined, more: object, token: object) => {
    creatures.push({ ...from, id, name: id, ...more });
    tokens.push({ id, sceneId: "s1", creatureId: id, size: 1, hidden: false, ...token });
  };
  for (let i = 0; i < 2; i++) {
    const position = place();
    const darkvision = random.pick([0, 0, 1.5, 3], 0);
    const isBlinded = random.chance(0.2);
    const blinded = { type: "condition", condition: "blinded", visibility: "gm_only" };
    add(`hero-${i}`, hero, { darkvision, markers: isBlinded ? [blinded] : [] }, { position });
    if (!isBlinded) watchers.push({ position, radius: darkvision * GRID });
  }
  for (let i = 0; i < 12; i++) {
    const size = random.pick([0.5, 1, 1, 2, 3], 1);
    add(`orc-${i}`, orc, { size }, { size, position: place() });
  }
  const parsed = tableStateSchema.parse({
    ...state,
    ...{ creatures, tokens },
    session: { ...state.session, curtain: { lowered: true } },
    scenes: [
      {
        ...scene,
        ...{ walls, openings, ambientLight: isNight ? "night" : "day" },
        lights: sources.map((source, i) => ({ id: `l${i}`, ...source })),
        zones: zone ? [{ id: "z", type: "indoor", polygon: cornersOf(zone) }] : [],
      },
    ],
  });
  const lights = sources.map(({ position, bright, dim }) => ({
    position,
    radius: (bright + dim) * GRID,
  }));
  const daylight = passable.flatMap((opening) => daylightAt(opening, zone));
  const truth = { blocking, lights, daylight, zone, isNight, watchers, cover };
  return { state: { ...parsed, scene: parsed.scenes[0] }, truth };
}

const cornersOf = ({ x, y, width, height }: Box): Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
];

/** Places spread over the disc of a token, and how many are surely and maybe seen. */
function look(
  [x, y]: Point,
  radius: number,
  count: number,
  truth: Truth,
  coverMargin: number,
): { sure: number; maybe: number; all: number } {
  const total = { sure: 0, maybe: 0, all: 0 };
  for (let i = 0; i < count * count; i++) {
    const dx = ((2 * (i % count) + 1) / count - 1) * radius;
    const dy = ((2 * Math.floor(i / count) + 1) / count - 1) * radius;
    if (Math.hypot(dx, dy) > radius) continue;
    const seen = isSeen([x + dx, y + dy], truth, coverMargin);
    total.all++;
    if (seen === 1) total.sure++;
    if (seen > 0) total.maybe++;
  }
  return total;
}

test("on random maps, the tokens and the places in sight are those that rays find", () => {
  const found = { in: 0, out: 0, partly: 0, cells: 0, doubtful: 0 };
  for (let seed = 0; seed < 80; seed++) {
    const { state, truth } = randomTable(makeRandom(seed));
    const game = new Game(state);
    if (truth.cover) {
      const shape = { type: "rectangle", area: truth.cover };
      game.run("paint_fog", { sceneId: "s1", action: "cover", shape });
    }
    game.run("set_curtain", { curtain: { lowered: false } });
    const { exploration, session, tokens } = game.state;
    if (!exploration) {
      expect(truth.watchers).toEqual([]);
      expect(session.knownCreatureIds).toEqual([]);
      continue;
    }
    const { cellSize, columns, rows, seen: mask } = exploration;

    // They have just been met, all those in sight and no other.
    const known = new Set(session.knownCreatureIds);
    for (const { id, position, size } of tokens.filter(({ id }) => id.startsWith("orc"))) {
      const label = `${id} of map ${seed}`;
      const radius = (size * GRID) / 2;
      // The rule: four places out of five for each square.
      const places = look(position, radius, Math.max(5, size * 5), truth, cellSize);
      if (places.sure >= 4) expect(known, label).toContain(id);
      if (places.maybe < 4) expect(known, label).not.toContain(id);
      // And what it means: a third of a square is enough, and it is never for nothing.
      const { sure, maybe, all } = look(position, radius, 15, truth, cellSize);
      if ((sure / all) * size * size > 0.34) expect(known, label).toContain(id);
      if (maybe === 0) expect(known, label).not.toContain(id);
      found[known.has(id) ? "in" : "out"]++;
      if (sure > 0 && maybe < all) found.partly++;
    }

    const bytes = Uint8Array.from(atob(mask), (char) => char.charCodeAt(0));
    const wrong: Point[] = [];
    for (let index = 0; index < columns * rows; index += 37) {
      const center: Point = [
        ((index % columns) + 0.5) * cellSize,
        (Math.floor(index / columns) + 0.5) * cellSize,
      ];
      if (center[0] > WIDTH || center[1] > HEIGHT) continue;
      const isExplored = ((bytes[index >> 3] ?? 0) & (0x80 >> (index & 7))) !== 0;
      const expected = isSeen(center, truth, cellSize);
      found[expected === 0.5 ? "doubtful" : "cells"]++;
      if (expected !== 0.5 && expected !== Number(isExplored)) wrong.push(center);
    }
    expect(wrong, `map ${seed}`).toEqual([]);
  }
  // The maps are not all easy ones.
  expect(Math.min(found.in, found.out, found.partly)).toBeGreaterThan(100);
  expect(found.doubtful).toBeLessThan(found.cells / 10);
}, 60_000);

test("a token exactly as large as its square is seen from the next room only through an opening", () => {
  for (const [state, expected] of [
    ["closed", []],
    ["open", ["orc"]],
  ] as const) {
    const game = new Game(roomsState({ opening: { type: "door", state }, names: ["ann", "orc"] }));
    game.run("move_token", { tokenId: "t-orc", position: at(4, 2) });
    expect(game.state.session.knownCreatureIds).toEqual(expected);
  }
});
