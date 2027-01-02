import type { PlayersView } from "@lucerna/schema";
import { expect, test } from "vitest";
import { playersFileIds, playersView } from "../src/index.ts";
import { apply, find, SECRET, tableState } from "./fixtures.ts";

const filesOf = (state: ReturnType<typeof tableState>) => [...playersFileIds(playersView(state))];

function tableOf(state: ReturnType<typeof tableState>): Extract<PlayersView, { stage: "table" }> {
  const view = playersView(state);
  if (view.stage !== "table") throw new Error(`Unexpected stage: ${view.stage}`);
  return view;
}

test.each(["everything", "party", "active_only", "active_highlighted"] as const)(
  "the view has the stored mode, here %s, and only what is not hidden",
  (visionMode) => {
    const state = tableState();
    state.session.visionMode = visionMode;
    const view = tableOf(state);
    expect(view.visionMode).toBe(visionMode);
    expect(view.scene).toMatchObject({
      exploration: visionMode === "everything" ? undefined : { cellSize: 80, explored: "/8A=" },
      framing: { x: 100, y: 50, width: 200, height: 100 },
    });
    expect(view.scene?.tokens.map(({ id }) => id)).toEqual(["t-hero", "t-guard"]);
    expect(JSON.stringify(view)).not.toMatch(new RegExp(`${SECRET}|boss|Strahd|s3|secret`));
  },
);

test("the players' screen loads the map shown and the active images of visible creatures", () => {
  const state = tableState();
  find(state.creatures, "guard").activeAppearanceId = "a1";
  find(state.creatures, "boss").appearances = [{ id: "a2", name: "A", imageId: "look-3" }];
  expect(filesOf(state).sort()).toEqual(["look-1", "look-2", "map-1"]);
  const shown = apply(state, "set_token_hidden", { tokenId: "t-boss", hidden: false }).state;
  expect(filesOf(shown)).toContain("look-3");
});

test("an active appearance without an image names no file, not even those of the others", () => {
  const state = tableState();
  const guard = find(state.creatures, "guard");
  guard.appearances = [
    { id: "a1", name: `${SECRET} picture`, imageId: "look-3" },
    { id: "a2", name: `${SECRET} initials` },
  ];
  guard.activeAppearanceId = "a2";
  const seen = tableOf(state).creatures.find(({ id }) => id === "guard");
  expect(seen?.imageId).toBeUndefined();
  expect(filesOf(state).sort()).toEqual(["look-2", "map-1"]);
  expect(JSON.stringify(tableOf(state))).not.toMatch(new RegExp(`${SECRET}|look-3`));
});

test("a new size of a hidden creature does not reach the players", () => {
  const before = tableState();
  const edit = { creatureId: "boss", changes: { size: 4 } };
  const { state } = apply(before, "edit_creature", edit);
  expect(find(state.tokens, "t-boss").size).toBe(4);
  expect(playersView(state)).toEqual(playersView(before));
});

test("it loads a video only if its effect is in the view", () => {
  const state = tableState();
  const [effect, followed] = state.scene?.effects ?? [];
  if (!state.scene || !effect || !followed) throw new Error("No effects");
  const video = (fileId: string) => ({ type: "animation" as const, source: { type: "video" as const, fileId } }); // prettier-ignore
  const placed = ({ id, position, shape, duration }: typeof effect) => ({ id, position, shape, duration }); // prettier-ignore
  state.scene.effects = [
    { ...placed(effect), ...video("fire") },
    { ...placed(followed), ...video("hidden"), attachedCreatureId: "boss" },
  ];
  expect(filesOf(state)).toContain("fire");
  expect(filesOf(state)).not.toContain("hidden");
});

test("under the curtain it loads only the illustration, if there is one, and the map behind it", () => {
  const lower = (curtain: object) =>
    filesOf(apply(tableState(), "set_curtain", { curtain: { lowered: true, ...curtain } }).state);
  expect(lower({ imageId: "curtain" }).sort()).toEqual(["curtain", "map-1"]);
  expect(lower({})).toEqual(["map-1"]);
});

test("it loads the image of the next scene only if the GM asked, or behind the curtain", () => {
  const state = tableState();
  expect(filesOf(state)).not.toContain("map-double");
  state.session.preparedSceneId = "s3";
  expect(filesOf(state).sort()).toEqual(["look-2", "map-1", "map-double"]);
  expect(JSON.stringify(playersView(state))).not.toMatch(new RegExp(`${SECRET}|s3|"width":800`));
  const curtain = { lowered: true, imageId: "curtain" };
  const lowered = apply(state, "set_curtain", { curtain }).state;
  expect(filesOf(lowered).sort()).toEqual(["curtain", "map-1", "map-double"]);
  const shown = apply(lowered, "show_scene", { sceneId: "s3" }).state;
  expect(filesOf(shown).sort()).toEqual(["curtain", "map-double"]);
  expect(shown.session.preparedSceneId).toBeUndefined();
});

test("a frozen view names no file", () => {
  const settings = { visionMode: "frozen", language: "en", distanceUnit: "feet" } as const;
  expect(playersFileIds({ stage: "frozen", ...settings }).size).toBe(0);
});
