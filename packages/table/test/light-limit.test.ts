import type { Light, Point, Scene, TableState, Wall } from "@lucerna/schema";
import { expect, test } from "vitest";
import { applyCommand, makeStep, playersView } from "../src/index.ts";
import { makeCommand, makeContext } from "./fixtures.ts";
import { PLACES, roomsState } from "./rooms.ts";

/** Too many lights, each of which reaches all the walls. */
const WALLS = Array.from({ length: 3_000 }, (_, i): Wall => {
  const at: Point = [401 + ((i * 7) % 390), 300 + ((i * 13) % 290)];
  return { id: `w${i}`, points: [at, [at[0] + 1, at[1] + 1]] };
});
const LIGHTS = Array.from({ length: 300 }, (_, i): Light => {
  const position: Point = [5 + (i % 40) * 5.3, 5 + Math.floor(i / 40) * 5.3];
  return { id: `l${i}`, position, bright: 0, dim: 20, color: "#ffffff" };
});

/** A table with this scene already saved, whatever its light. */
function stored(change: (scene: Scene) => Partial<Scene>, names?: (keyof typeof PLACES)[]) {
  const state = roomsState({ ...(names && { names }), ambientLight: "night" });
  const [scene, ...others] = state.scenes;
  if (!scene) throw new Error("There is no scene");
  const changed = { ...scene, ...change(scene) };
  return { ...state, scene: changed, scenes: [changed, ...others] };
}
const withWalls = (scene: Scene, lights: Light[]) => ({
  walls: [...scene.walls, ...WALLS],
  lights,
});

/** Edits the scene shown as the editor does. */
function edit(state: TableState, change: (scene: Scene) => Partial<Scene>) {
  const [scene] = state.scenes;
  const step = scene && makeStep(scene, { ...scene, ...change(scene) });
  if (!step) throw new Error("Nothing changes");
  const { type, ...fields } = step.edit;
  return applyCommand(state, makeCommand(type, fields), makeContext());
}
const TOO_MUCH = { code: "not_applicable", params: { reason: "too_much_light" } };

test("an edit that makes too much light is refused, and the GM is told why", () => {
  const state = stored((scene) => withWalls(scene, []));
  expect(edit(state, () => ({ lights: LIGHTS }))).toEqual({ ok: false, error: TOO_MUCH });
  expect(edit(state, () => ({ lights: LIGHTS.slice(0, 20) })).ok).toBe(true);
});

test("larger squares can make it too", () => {
  const small = LIGHTS.map((light) => ({ ...light, dim: 0.1 }));
  const grid = { size: 1, offsetX: 0, offsetY: 0 };
  const state = stored((scene) => ({ ...withWalls(scene, small), grid }));
  const scale = (size: number) =>
    applyCommand(state, makeCommand("set_grid", { sceneId: "s1", grid: { ...grid, size } }), makeContext()); // prettier-ignore
  expect(scale(2).ok).toBe(true);
  expect(scale(20_000)).toEqual({ ok: false, error: TOO_MUCH });
});

test("a scene stored like that opens, works and can only become simpler", () => {
  const state = stored((scene) => withWalls(scene, LIGHTS));
  expect(playersView(state).stage).toBe("table");
  const open = { sceneId: "s1", openingId: "o", state: "open" };
  expect(applyCommand(state, makeCommand("set_door_state", open), makeContext()).ok).toBe(true);
  expect(edit(state, ({ lights }) => ({ lights: lights.slice(1) })).ok).toBe(true);
  const more = { ...LIGHTS[0], id: "more" } as Light;
  expect(edit(state, ({ lights }) => ({ lights: [...lights, more] }))).toEqual({ ok: false, error: TOO_MUCH }); // prettier-ignore
});

test("the tokens that there is no time to look for are not in sight", () => {
  const box: Wall = { id: "box", points: [[0, 60], [230, 60], [230, 0]] }; // prettier-ignore
  const candle: Light = { ...(LIGHTS[0] as Light), id: "candle", position: [150, 500], dim: 1 };
  /** Ann, an orc beside a candle, and before it a crowd in the dark, as the other lights are in a box. */
  const seenWith = (count: number) => {
    const state = stored(
      (scene) => ({
        walls: [...scene.walls, box],
        openings: [{ id: "o", type: "window", from: [400, 1], to: [400, 599] }],
        lights: [...LIGHTS, candle],
      }),
      ["ann", "orc"],
    );
    const [ann, orc] = state.tokens;
    const creature = state.creatures.find(({ id }) => id === "orc");
    if (!ann || !orc || !creature) throw new Error("Someone is missing");
    const ids = Array.from({ length: count }, (_, i) => `m${i}`);
    const view = playersView({
      ...state,
      creatures: [...state.creatures, ...ids.map((id) => ({ ...creature, id }))],
      tokens: [
        ann,
        ...ids.map((id) => ({ ...orc, id: `t-${id}`, creatureId: id, size: 2, position: [680, 300] as Point })), // prettier-ignore
        { ...orc, position: [150, 480] as Point },
      ],
    });
    return view.stage === "table" ? view.scene?.tokens.map(({ creatureId }) => creatureId) : [];
  };
  expect(seenWith(10)).toEqual(["ann", "orc"]);
  expect(seenWith(2_000)).toEqual(["ann"]);
});
