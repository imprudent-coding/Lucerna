import { decodeMask, parseCommand, stepSummarySchema, type CommandType, type TableState } from "@lucerna/schema"; // prettier-ignore
import { expect, test } from "vitest";
import { find, Game, tableState } from "./fixtures.ts";
import { makeRandom, randomFields } from "./random-commands.ts";

const changed = { code: "not_applicable", params: { reason: "changed_elsewhere" } };

test.each(Array.from({ length: 30 }, (_, seed) => seed))(
  "undoing everything gives back each state, seed %i",
  (seed) => {
    const random = makeRandom(seed);
    const game = new Game();
    const types = stepSummarySchema.shape.command.options;
    const states = [game.state];
    for (let i = 0; i < 400; i++) {
      const type = random.pick<CommandType>(types, "next_turn");
      const fields = randomFields(type, game.state, random) as { changes?: object };
      // The other fields of a creature are not part of a step.
      if (type === "edit_creature") fields.changes = { maxHitPoints: 1 + (i % 20) };
      const parsed = parseCommand({ type, requestId: "r", ...fields });
      if (!parsed.ok) continue;
      const before = game.state;
      const result = game.try(parsed.command);
      if (!result.ok || game.state === before) continue;
      expect(game.state.lastStep).toMatchObject({ id: game.revision, command: type });
      states.push(game.state);
    }
    expect(states.length).toBeGreaterThan(100);
    for (const expected of states.slice(0, -1).reverse()) {
      const { explorations } = game.state;
      game.undo();
      const fogOf = (state: TableState) =>
        state.explorations
          .filter(({ covered, revealed }) => covered ?? revealed)
          .map(({ sceneId, covered, revealed }) => [sceneId, covered, revealed])
          .sort();
      expect(fogOf(game.state)).toEqual(fogOf(expected));
      // What was explored since stays, with an exploration for it, and what was cleared comes back.
      for (const { sceneId, seen } of [...explorations, ...expected.explorations]) {
        const now = game.state.explorations.find((other) => other.sceneId === sceneId);
        const cells = decodeMask(now?.seen ?? "");
        expect(decodeMask(seen).every((byte, i) => (byte & ~(cells[i] ?? 0)) === 0)).toBe(true);
      }
      const rest = { explorations: [], exploration: undefined };
      expect({ ...game.state, ...rest }).toEqual({ ...expected, ...rest });
    }
    expect(game.refuse("undo", { stepId: 1 })).toEqual(changed);
  },
);

test("only the last step is undone, and by one window", () => {
  const game = new Game();
  game.run("apply_damage", { creatureIds: ["hero"], amount: 3 });
  const first = game.state.lastStep?.id;
  game.run("apply_damage", { creatureIds: ["hero", "guard"], amount: 1 });
  expect(game.state.lastStep).toEqual({
    id: 2,
    command: "apply_damage",
    creatureIds: ["hero", "guard"],
    amount: 1,
    expired: [],
  });
  expect(game.refuse("undo", { stepId: first })).toEqual(changed);
  game.run("undo", { stepId: 2 });
  expect(game.refuse("undo", { stepId: 2 })).toEqual(changed);
  // The number of a step is never used again.
  game.run("apply_damage", { creatureIds: ["hero"], amount: 1 });
  expect(game.state.lastStep?.id).toBe(4);
});

test("the last step has the amount, also after an undo, and only where there is one", () => {
  const game = new Game();
  const creatureIds = ["hero"];
  game.run("apply_damage", { creatureIds, amount: 3 });
  game.run("apply_healing", { creatureIds, amount: 2 });
  expect(game.state.lastStep).toMatchObject({ command: "apply_healing", amount: 2 });
  game.run("set_temporary_hit_points", { creatureIds, amount: 9 });
  expect(game.state.lastStep).toMatchObject({ amount: 9 });
  game.run("remove_combatants", { creatureIds });
  expect(game.state.lastStep).not.toHaveProperty("amount");
  game.undo();
  game.undo();
  game.undo();
  expect(game.state.lastStep).toMatchObject({ command: "apply_damage", amount: 3 });
});

test("what else happened to the creature stays", () => {
  const game = new Game();
  game.run("apply_damage", { creatureIds: ["hero"], amount: 5 });
  game.run("edit_creature", { creatureId: "hero", changes: { name: "Other" } });
  game.run("set_active_appearance", { creatureId: "hero", appearanceId: "a1" });
  game.run("move_token", { tokenId: "t-hero", position: [7, 7] });
  expect(game.state.lastStep?.command).toBe("apply_damage");
  game.undo();
  expect(find(game.state.creatures, "hero")).toMatchObject({
    name: "Other",
    activeAppearanceId: "a1",
    hitPoints: { current: 7, temporary: 2 },
  });
  expect(find(game.state.tokens, "t-hero").position).toEqual([7, 7]);
});

test("a creature deleted since is skipped, also in the order and in the turn", () => {
  const game = new Game();
  const from = game.state.session.turn;
  game.run("previous_turn", { from });
  expect(game.state.session.turn).toMatchObject({ creatureId: "guard" });
  game.run("apply_damage", { creatureIds: ["boss"], amount: 3 });
  game.run("delete_creature", { creatureId: "boss" });
  // It has nothing left to give back, and it is undone all the same.
  game.undo();
  game.undo();
  expect(game.state.session).toMatchObject({
    initiative: [{ creatureId: "hero" }, { creatureId: "guard" }],
    turn: { round: 3, creatureId: "hero" },
  });
  expect(game.state).not.toHaveProperty("lastStep");
});

test("a card edited since keeps its text, and its uses within the new maximum", () => {
  const game = new Game();
  const owner = { kind: "creature", id: "hero" };
  const usesOf = (state: TableState) => find(state.creatures, "hero").quickCards[0];
  const edit = (changes: object) => game.run("edit_quick_card", { owner, cardId: "q1", changes });
  edit({ uses: { max: 5, recovery: "long_rest" } });
  expect(game.state).not.toHaveProperty("lastStep");
  game.run("set_quick_card_uses", { creatureId: "hero", cardId: "q1", remaining: 1 });
  edit({ name: "New", uses: { max: 3, recovery: "short_rest" } });
  game.undo();
  expect(usesOf(game.state)).toMatchObject({
    name: "New",
    uses: { remaining: 3, max: 3, recovery: "short_rest" },
  });
});

test("a command that changes nothing makes no step", () => {
  const state = tableState();
  const game = new Game(state);
  expect(game.run("apply_healing", { creatureIds: ["hero"], amount: 3 })).toHaveProperty(
    "lastStep",
  );
  expect(game.run("apply_healing", { creatureIds: ["hero"], amount: 3 })).toEqual({});
  expect(game.run("edit_creature", { creatureId: "hero", changes: { speed: 1 } })).not.toHaveProperty("lastStep"); // prettier-ignore
  expect(game.steps).toHaveLength(1);
});

test("the same content with the fields in another order is not a change", () => {
  const game = new Game();
  const marker = {
    type: "condition",
    condition: "poisoned",
    visibility: "everyone",
    roundsLeft: 2,
  };
  game.run("add_marker", { creatureIds: ["boss"], marker });
  // As the storage gives it back.
  for (const creature of game.state.creatures) {
    creature.markers = creature.markers.map(
      (item) => Object.fromEntries(Object.entries(item).reverse()) as typeof item,
    );
  }
  expect(game.run("add_marker", { creatureIds: ["boss"], marker })).toEqual({});
  expect(game.steps).toHaveLength(1);
});
