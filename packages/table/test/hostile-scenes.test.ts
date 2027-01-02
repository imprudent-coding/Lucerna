import { lightScene, maxLooks, prepareObstacles } from "@lucerna/engine";
import { MAX_OPENINGS, parseEntity, sceneSchema, type Scene } from "@lucerna/schema";
import { expect, test } from "vitest";
import { hasTooMuchLight, Sight } from "../src/index.ts";
import { HOSTILE } from "./hostile-scenes.ts";
import { makeRandom } from "./random-commands.ts";
import { roomsState } from "./rooms.ts";

/** How much each step of the server makes of a scene by day, whatever the time. */
function countWork(scene: Scene) {
  const shown = new Sight().shownTo(scene);
  const obstacles = prepareObstacles(shown.scene);
  const { lights } = lightScene(obstacles, shown.scene);
  const sum = (count: (light: (typeof lights)[number]) => number) =>
    lights.reduce((total, light) => total + count(light), 0);
  return {
    openings: shown.scene.openings.length,
    walls: shown.scene.walls.length,
    segments: obstacles.segments.length,
    lookedAt: obstacles.segments.length * maxLooks(obstacles),
    reached: sum(({ reach }) => reach.x.length),
    corners: sum(({ bright, lit }) => bright.length + lit.length),
    isWhole: shown.isComplete && obstacles.work < 1 && lights.length >= scene.lights.length,
  };
}

const drawnWalls = ({ walls }: Scene) => walls.reduce((total, { points }) => total + points.length - 1, 0); // prettier-ignore

test.each(Object.entries(HOSTILE))(
  "the work is bounded: %s",
  (_, make) => {
    const state = roomsState({ names: ["ann"] });
    const [room] = state.scenes;
    if (!room) throw new Error("There is no scene");
    const empty = { walls: [], openings: [], lights: [], zones: [] };
    const image = { ...room.image, width: 10_000, height: 10_000 };
    const scene: Scene = { ...room, ...empty, image, ...make(makeRandom(1)) };
    expect(parseEntity(sceneSchema, scene).ok).toBe(true);
    const work = countWork(scene);
    const drawn = drawnWalls(scene);
    expect(work.openings).toBeLessThanOrEqual(2 * MAX_OPENINGS);
    expect(work.walls).toBeLessThanOrEqual(drawn + 50_000);
    // Each opening cuts a wall in one piece more, and the joints have a bound of their own.
    expect(work.segments).toBeLessThanOrEqual(2 * work.walls + 2 * work.openings + 20_000);
    expect(work.lookedAt).toBeLessThanOrEqual(Math.max(150_000, 6 * work.segments));
    expect(work.reached).toBeLessThan(1_500_000);
    expect(work.corners).toBeLessThan(3_000_000);
    // Nothing is left out without a word to the GM.
    if (!work.isWhole) {
      expect(hasTooMuchLight({ ...state, scenes: [scene], scene }, scene)).toBe(true);
    }
  },
  60_000,
);

test("too many pieces of windows are too much, and a few are not", () => {
  const state = roomsState();
  const [room] = state.scenes;
  if (!room) throw new Error("There is no scene");
  const make = HOSTILE["windows split by secret doors"];
  const scene: Scene = { ...room, ...make?.(makeRandom(1)), image: { ...room.image, width: 10_000, height: 10_000 } }; // prettier-ignore
  const heavy = { ...state, scenes: [scene], scene };
  expect(hasTooMuchLight(heavy, scene)).toBe(true);
  const few = { ...scene, openings: scene.openings.filter((_, i) => i % 100 === 0) };
  expect(hasTooMuchLight(heavy, few)).toBe(false);
});
