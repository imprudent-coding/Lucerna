import type { TableState } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import { find, Game } from "./fixtures.ts";

const reason = (code: string, id?: string) => ({
  code: "not_applicable",
  params: { reason: code, ...(id !== undefined && { id }) },
});

describe.each(["creature", "monster_template"] as const)("the quick cards of a %s", (kind) => {
  const owner = { kind, id: kind === "creature" ? "hero" : "mt1" };
  const cardsOf = (state: TableState) =>
    (kind === "creature" ? find(state.creatures, owner.id) : find(state.monsterTemplates, owner.id))
      .quickCards;

  test("are added with all their uses, edited, reordered and removed", () => {
    const game = new Game();
    const card = { name: "Breath", text: "Cold.", link: "https://example.org/" };
    game.run("add_quick_card", { owner, card: { ...card, uses: { max: 3, recovery: "long_rest" } } }); // prettier-ignore
    const added = cardsOf(game.state)[1];
    const id = added?.id;
    expect(added).toEqual({ id, ...card, uses: { remaining: 3, max: 3, recovery: "long_rest" } });

    const edit = (changes: object) => {
      game.run("edit_quick_card", { owner, cardId: id, changes });
      return cardsOf(game.state).find((other) => other.id === id);
    };
    expect(edit({ uses: { max: 2, recovery: "short_rest" }, link: null })).toEqual({
      id,
      name: "Breath",
      text: "Cold.",
      uses: { remaining: 2, max: 2, recovery: "short_rest" },
    });
    // A higher maximum gives back nothing.
    expect(edit({ uses: { max: 4, recovery: "short_rest" } })).toMatchObject({
      uses: { remaining: 2 },
    });
    expect(edit({ uses: null, name: "Roar" })).toEqual({ id, name: "Roar", text: "Cold." });

    game.run("reorder_quick_cards", { owner, cardIds: [id, "q1"] });
    expect(cardsOf(game.state).map((other) => other.id)).toEqual([id, "q1"]);
    const reorder = { owner, cardIds: ["q1"] };
    expect(game.refuse("reorder_quick_cards", reorder)).toEqual(reason("changed_elsewhere"));
    game.run("remove_quick_card", { owner, cardId: "q1" });
    expect(game.refuse("remove_quick_card", { owner, cardId: "q1" })).toEqual({
      code: "not_found",
      params: { of: "quick_card", id: "q1" },
    });
  });
});

test("the uses are set within the maximum, and a copy has them all", () => {
  const game = new Game();
  const owner = { kind: "creature", id: "hero" };
  const set = { creatureId: "hero", cardId: "q1" };
  expect(game.refuse("set_quick_card_uses", { ...set, remaining: 1 })).toEqual(
    reason("unlimited_uses", "q1"),
  );
  const changes = { uses: { max: 3, recovery: "long_rest" } };
  game.run("edit_quick_card", { owner, cardId: "q1", changes });
  game.run("set_quick_card_uses", { ...set, remaining: 0 });
  expect(game.run("set_quick_card_uses", { ...set, remaining: 0 })).toEqual({});
  expect(game.refuse("set_quick_card_uses", { ...set, remaining: 4 })).toMatchObject({
    code: "invalid_message",
  });
  game.run("duplicate_creature", { creatureId: "hero" });
  const usesOf = (index: number) => game.state.creatures.at(index)?.quickCards[0]?.uses?.remaining;
  expect([usesOf(0), usesOf(-1)]).toEqual([0, 3]);
});

test("tips are added, edited in their place, reordered and removed", () => {
  const game = new Game();
  const textsOf = () => game.state.campaign.tips.map(({ text }) => text);
  game.run("add_tip", { tip: { scope: "general", text: "Share the light." } });
  game.run("edit_tip", { tipId: "t1", tip: { scope: "scene", sceneId: "s2", text: "Look up." } });
  expect(textsOf()).toEqual(["Look up.", "It smells of smoke.", "It is cold.", "Share the light."]);
  expect(game.state.campaign.tips[0]).toMatchObject({ id: "t1", scope: "scene", sceneId: "s2" });
  const ids = game.state.campaign.tips.map(({ id }) => id).reverse();
  game.run("reorder_tips", { tipIds: ids });
  expect(textsOf()[0]).toBe("Share the light.");
  game.run("remove_tip", { tipId: "t1" });
  expect(textsOf()).toHaveLength(3);

  const missing = (of: string, id: string) => ({ code: "not_found", params: { of, id } });
  expect(game.refuse("reorder_tips", { tipIds: ids })).toEqual(missing("tip", "t1"));
  expect(game.refuse("reorder_tips", { tipIds: ids.slice(0, 2) })).toEqual(
    reason("changed_elsewhere"),
  );
  const tip = { scope: "scene", sceneId: "nowhere", text: "T" };
  expect(game.refuse("add_tip", { tip })).toEqual(missing("scene", "nowhere"));
  expect(game.refuse("edit_tip", { tipId: "t2", tip })).toEqual(missing("scene", "nowhere"));
});
