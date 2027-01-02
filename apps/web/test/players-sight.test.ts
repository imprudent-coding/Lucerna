import { lightScene, lookFrom, prepareObstacles } from "@lucerna/engine";
import { encodeMask, type PlayersView } from "@lucerna/schema";
import { beforeEach, expect, test, vi } from "vitest";
import { toShownMap } from "../src/players/players-model.ts";
import { PlayersSight } from "../src/players/players-sight.ts";

vi.mock("@lucerna/engine", async (importActual) => {
  const actual = await importActual<typeof import("@lucerna/engine")>();
  return {
    ...actual,
    lightScene: vi.fn(actual.lightScene),
    lookFrom: vi.fn(actual.lookFrom),
    prepareObstacles: vi.fn(actual.prepareObstacles),
  };
});
beforeEach(() => vi.clearAllMocks());

type TableView = Extract<PlayersView, { stage: "table" }>;
type Scene = NonNullable<TableView["scene"]>;

const mask = (...bytes: number[]) => encodeMask(new Uint8Array(bytes));
/** Two rooms with a door between them, and a character in each. */
const scene = (changes: Partial<Scene> = {}): Scene => ({
  image: { fileId: "map", width: 400, height: 200 },
  grid: { size: 50, offsetX: 0, offsetY: 0 },
  ambientLight: "night",
  walls: [{ id: "wall-1", points: [[200, 0], [200, 200]] }], // prettier-ignore
  openings: [{ id: "opening-1", type: "door", from: [200, 50], to: [200, 100], state: "closed" }],
  lights: [{ id: "light-1", position: [300, 100], bright: 1, dim: 1, color: "#ffb066" }],
  zones: [],
  effects: [],
  tokens: [token("ada", 100), token("bo", 300), token("rat", 320)],
  exploration: { cellSize: 100, columns: 4, rows: 2, explored: mask(0b10001000) },
  ...changes,
});
function token(creatureId: string, x: number): Scene["tokens"][number] {
  return { id: `${creatureId}-token`, creatureId, position: [x, 75], size: 1 };
}
const view = (changes: Partial<Scene> = {}, rest: Partial<TableView> = {}): TableView => ({
  stage: "table",
  visionMode: "party",
  language: "en",
  distanceUnit: "metres",
  scene: scene(changes),
  creatures: [
    { id: "ada", kind: "character", name: "Ada", markers: [], sight: { darkvision: 2 } },
    { id: "bo", kind: "character", name: "Bo", markers: [], sight: { darkvision: 0 } },
    { id: "rat", kind: "monster", name: "Rat", markers: [] },
  ],
  initiative: [],
  ...rest,
});

/** What is drawn after each of these views, which come one after the other. */
function shown(...views: TableView[]) {
  const sight = new PlayersSight();
  // As the server sends them: nothing is the same object as before.
  return views.map((next) => toShownMap(structuredClone(next), (id) => id, sight) ?? fail());
}
function fail(): never {
  throw new Error("There is no map");
}
const fogs = (...views: TableView[]) => shown(...views).map(({ fog }) => fog ?? fail());

test("the characters with a sight look, and a closed door stops them", () => {
  const [fog] = fogs(view());
  expect(fog?.views.map(({ isDimmed }) => isDimmed)).toEqual([false, false]);
  const [ada, bo] = fog?.views ?? [];
  expect(ada?.sight.center).toEqual([100, 75]);
  expect(Math.max(...(ada?.sight.polygon ?? []).map(([x]) => x))).toBeCloseTo(200);
  expect(Math.min(...(bo?.sight.polygon ?? []).map(([x]) => x))).toBeCloseTo(200);
  expect(ada?.darkvision.polygon.length).toBeGreaterThan(3);
  expect(bo?.darkvision.polygon).toEqual([]);
  expect(fog?.cells?.explored).toEqual(new Uint8Array([0b10001000]));
});

test("nobody looks without a sight, and the map is covered all the same", () => {
  const creatures = view().creatures.map(({ id, name }) => ({ id, name, kind: "character" as const, markers: [] })); // prettier-ignore
  const [fog] = fogs(view({ exploration: undefined }, { creatures }));
  expect(fog?.views).toEqual([]);
  expect(fog?.cells).toBeNull();
});

test("only the mode that shows everything has no fog", () => {
  for (const visionMode of ["party", "active_only", "active_highlighted", "frozen"] as const) {
    expect(shown(view({}, { visionMode }))[0]?.fog).not.toBeNull();
  }
  const [model] = shown(view({}, { visionMode: "everything" }));
  expect(model?.fog).toBeNull();
  expect(model?.light?.outdoors).toBe("darkness");
});

test("the others are dimmed and the active character is marked", () => {
  const active = { turn: { creatureId: "ada", round: 1 }, initiative: ["ada", "bo", "rat"] };
  const [all, one, monster] = shown(
    view({}, active),
    view({}, { ...active, visionMode: "active_highlighted", highlightedId: "ada" }),
    view({}, { ...active, turn: { creatureId: "rat", round: 1 } }),
  );
  expect(all?.fog?.views.map(({ isDimmed }) => isDimmed)).toEqual([false, false]);
  expect(one?.fog?.views.map(({ isDimmed }) => isDimmed)).toEqual([false, true]);
  expect(one?.tokens.map(({ isActive }) => isActive)).toEqual([true, false, false]);
  expect(monster?.tokens.some(({ isActive }) => isActive)).toBe(false);
});

test("the same view again is the same drawing, without any work", () => {
  const sight = new PlayersSight();
  const first = toShownMap(view(), (id) => id, sight);
  vi.clearAllMocks();
  const second = toShownMap(view({ tokens: [token("ada", 100), token("bo", 300), token("rat", 350)] }), (id) => id, sight); // prettier-ignore
  expect(second?.fog).toBe(first?.fog);
  expect(second?.light).toBe(first?.light);
  for (const work of [lightScene, lookFrom, prepareObstacles]) expect(work).not.toHaveBeenCalled();
});

test("a step computes only the view of who walks, and the drawing can wait for it", () => {
  const sight = new PlayersSight();
  const before = toShownMap(view(), (id) => id, sight)?.fog;
  vi.clearAllMocks();
  const exploration = { ...scene().exploration, explored: mask(0b11001000) } as Scene["exploration"]; // prettier-ignore
  const tokens = [token("ada", 120), token("bo", 300)];
  const after = toShownMap(view({ tokens, exploration }), (id) => id, sight)?.fog;
  expect(lookFrom).toHaveBeenCalledOnce();
  expect(prepareObstacles).not.toHaveBeenCalled();
  expect(lightScene).not.toHaveBeenCalled();
  expect(after?.views[0]).not.toBe(before?.views[0]);
  expect(after?.views[1]).toBe(before?.views[1]);
  expect(after?.basis).toBe(before?.basis);
});

const walked = [token("ada", 120), token("bo", 300)];
const explored = scene().exploration as NonNullable<Scene["exploration"]>;
test.each<[string, TableView]>([
  ["a door", view({ openings: [{ id: "opening-1", type: "door", from: [200, 50], to: [200, 100], state: "open" }] })], // prettier-ignore
  ["a light", view({ lights: [] })],
  ["the cover", view({ exploration: { ...explored, covered: mask(0b10000000) } })],
  ["the explored places", view({ exploration: { ...explored, explored: mask(0b00001000) } })],
  ["the mode", view({}, { visionMode: "active_only" })],
  ["who is highlighted", view({}, { highlightedId: "bo" })],
  ["who looks", view({}, { creatures: view().creatures.slice(1) })],
])("the drawing does not wait for a step if %s changes with it", (_, changed) => {
  const next = { ...changed, scene: { ...(changed.scene ?? scene()), tokens: walked } };
  const [before, after] = fogs(view(), next);
  expect(after?.basis).not.toBe(before?.basis);
});
