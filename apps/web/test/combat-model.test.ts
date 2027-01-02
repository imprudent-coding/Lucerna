import { playersView } from "@lucerna/table";
import { afterEach, expect, test, vi } from "vitest";
import { Game, tableState } from "../../../packages/table/test/fixtures.ts";
import {
  findEffects,
  findPlayersOrder,
  moveTo,
  nextWithoutResult,
  parseResult,
  placeAt,
  rollInitiative,
} from "../src/gm/combat/model.ts";
import { NO_NEWS, readStep } from "../src/gm/combat/news.ts";

afterEach(() => vi.restoreAllMocks());

const ids = ["a", "b", "c", "d"];

test("moves a creature before another one or to the end", () => {
  expect(moveTo(ids, { id: "d", before: "b" })).toEqual(["a", "d", "b", "c"]);
  expect(moveTo(ids, { id: "a", before: null })).toEqual(["b", "c", "d", "a"]);
  // One of the two was removed by another window.
  expect(moveTo(ids, { id: "x", before: "b" })).toBe(ids);
  expect(moveTo(ids, { id: "a", before: "x" })).toBe(ids);
  for (const index of ids.keys()) expect(moveTo(ids, placeAt(ids, "c", index)).indexOf("c")).toBe(index); // prettier-ignore
  expect(placeAt(ids, "c", -1).before).toBe("a");
  expect(placeAt(ids, "c", 9).before).toBeNull();
});

test("says who loses its turn in the round and who has another one", () => {
  expect(findEffects(ids, ["b", "c", "a", "d"], "a")).toEqual({ skipped: ["b", "c"], again: [] });
  expect(findEffects(ids, ["a", "d", "b", "c"], "d")).toEqual({ skipped: [], again: ["b", "c"] });
  expect(findEffects(ids, ["d", "a", "b", "c"], "b")).toEqual({ skipped: ["d"], again: [] });
  expect(findEffects(ids, ["a", "b", "d", "c"], "b")).toEqual({ skipped: [], again: [] });
  expect(findEffects(ids, ["d", "a", "b", "c"], undefined)).toEqual({ skipped: [], again: [] });
});

test("reads a result", () => {
  expect([" 17 ", "-2", "\u22123", "+4", "-0", ""].map(parseResult)).toEqual([17, -2, -3, 4, 0, null]); // prettier-ignore
  for (const text of ["12.5", "abc", "-", "1e3", "1001"]) expect(parseResult(text)).toBeUndefined();
});

test("finds the next one without a result, from the first again after the last", () => {
  const order = [3, null, 2, null].map((result, index) => ({ creatureId: ids[index] ?? "", result })); // prettier-ignore
  expect(nextWithoutResult(order, "b")).toBe("d");
  expect(nextWithoutResult(order, "d")).toBe("b");
  expect(nextWithoutResult(order.slice(0, 2), "b")).toBeUndefined();
});

test("rolls from 1 to 20 plus the bonus, once for a template if asked", () => {
  const [, guard] = tableState().creatures;
  if (!guard) throw new Error("There is no guard");
  const group = ids.map((id, index) => ({ ...guard, id, initiativeBonus: index }));
  const random = vi.spyOn(Math, "random").mockReturnValueOnce(0).mockReturnValueOnce(0.9999);
  random.mockReturnValue(0.5);
  expect(rollInitiative(group, { isShared: false }).map(({ result }) => result)).toEqual([1, 21, 13, 14]); // prettier-ignore
  random.mockClear();
  expect(rollInitiative(group, { isShared: true }).map(({ result }) => result)).toEqual([11, 12, 13, 14]); // prettier-ignore
  expect(random).toHaveBeenCalledOnce();
});

test("knows the order of the players as their view has it, also while their screen is paused", () => {
  const state = tableState();
  const view = playersView(state);
  if (view.stage !== "table") throw new Error("There is no table");
  const known = findPlayersOrder(state);
  expect([...known.ids]).toEqual(view.initiative);
  expect(known).toMatchObject({ turnId: view.turn?.creatureId, isPaused: false });
  expect(known.ids.has("boss")).toBe(false);
  state.session.visionMode = "frozen";
  expect(findPlayersOrder(state)).toEqual({ ...known, isPaused: true });
});

test("keeps the news of older steps until they are undone", () => {
  const table = new Game();
  const poisoned = { type: "condition", condition: "poisoned", visibility: "everyone" };
  table.run("add_marker", { creatureIds: ["hero"], marker: { type: "concentration", visibility: "everyone" } }); // prettier-ignore
  table.run("add_marker", { creatureIds: ["boss"], marker: { ...poisoned, roundsLeft: 1, countsAt: "start" } }); // prettier-ignore
  table.run("apply_damage", { creatureIds: ["hero"], amount: 1 });
  let news = readStep(NO_NEWS, table.state);
  expect(news.items).toMatchObject([{ kind: "check", name: "Mira", difficulty: 10 }]);
  expect(readStep(news, table.state)).toBe(news);
  // The hidden boss acts again in the next round.
  for (let turn = 0; turn < 3; turn++) {
    table.run("next_turn", { from: table.state.session.turn });
    news = readStep(news, table.state);
  }
  expect(news.items.map(({ kind, name }) => [kind, name])).toEqual([["check", "Mira"], ["expired", "Strahd"]]); // prettier-ignore
  table.run("undo", { stepId: table.state.lastStep?.id });
  news = readStep(news, table.state);
  expect(news.items.map(({ kind }) => kind)).toEqual(["check"]);
  // What was dismissed does not come back with an undo.
  news = { ...news, items: [] };
  table.run("undo", { stepId: table.state.lastStep?.id });
  expect(readStep(news, table.state).items).toEqual([]);
});
