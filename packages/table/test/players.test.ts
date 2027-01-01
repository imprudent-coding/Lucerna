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

test.each(["party", "frozen", "active_only"] as const)(
  "until phase 4 the whole map is shown, even if the stored mode is %s",
  (visionMode) => {
    const state = tableState();
    state.session.visionMode = visionMode;
    const view = tableOf(state);
    expect(view.visionMode).toBe("everything");
    expect(view.scene).toMatchObject({
      exploration: undefined,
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

test("under the curtain it loads only the illustration, if there is one", () => {
  const lower = (curtain: object) =>
    filesOf(apply(tableState(), "set_curtain", { curtain: { lowered: true, ...curtain } }).state);
  expect(lower({ imageId: "curtain" })).toEqual(["curtain"]);
  expect(lower({})).toEqual([]);
});

test("a frozen view names no file", () => {
  const settings = { visionMode: "frozen", language: "en", distanceUnit: "feet" } as const;
  expect(playersFileIds({ stage: "frozen", ...settings }).size).toBe(0);
});
