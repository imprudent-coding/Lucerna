import type { StatusMarker, TableState } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import { find, Game, tableState } from "./fixtures.ts";

const refusal = (reason: string, id?: string) => ({
  code: "not_applicable",
  params: { reason, ...(id !== undefined && { id }) },
});
const orderOf = ({ session }: TableState) =>
  session.initiative.map(({ creatureId, result }) => `${creatureId} ${result}`);
const turnOf = ({ session: { turn } }: TableState) => turn && `${turn.creatureId} ${turn.round}`;

/** The table of the fixtures before combat, in the order hero, guard, boss. */
function start() {
  const state = tableState();
  delete state.session.turn;
  for (const creature of state.creatures) creature.markers = [];
  const game = new Game(state);
  game.run("start_combat");
  return game;
}

describe("the order", () => {
  test("each goes after the same result or a higher one, and at the end without one", () => {
    const state = tableState();
    state.session.initiative = [];
    delete state.session.turn;
    const game = new Game(state);
    const add = (...combatants: [string, number | null][]) =>
      game.run("add_combatants", {
        combatants: combatants.map(([creatureId, result]) => ({ creatureId, result })),
      });
    add(["boss", null], ["guard", 12]);
    expect(orderOf(game.state)).toEqual(["guard 12", "boss null"]);
    add(["hero", 12], ["guard", 30]);
    expect(orderOf(game.state)).toEqual(["guard 12", "hero 12", "boss null"]);
    game.run("set_initiative", { results: [{ creatureId: "boss", result: 20 }] });
    expect(orderOf(game.state)).toEqual(["boss 20", "guard 12", "hero 12"]);
    game.run("set_initiative", { results: [{ creatureId: "boss", result: -2 }] });
    expect(orderOf(game.state)).toEqual(["guard 12", "hero 12", "boss -2"]);
  });

  test("the same result again does not move a creature that the GM dragged", () => {
    const game = start();
    game.run("reorder_initiative", { creatureIds: ["boss", "hero", "guard"] });
    expect(orderOf(game.state)).toEqual(["boss 3", "hero 20", "guard 12"]);
    expect(turnOf(game.state)).toBe("hero 1");
    const results = [{ creatureId: "boss", result: 3 }];
    expect(game.run("set_initiative", { results })).toEqual({});
  });

  test("an order or a result for other creatures is refused", () => {
    const game = start();
    game.run("remove_combatants", { creatureIds: ["boss"] });
    const reorder = (...creatureIds: string[]) =>
      game.refuse("reorder_initiative", { creatureIds });
    expect(reorder("boss", "hero", "guard")).toEqual(refusal("changed_elsewhere", "boss"));
    expect(reorder("hero")).toEqual(refusal("changed_elsewhere"));
    const results = [{ creatureId: "boss", result: 3 }];
    expect(game.refuse("set_initiative", { results })).toEqual(
      refusal("changed_elsewhere", "boss"),
    );
  });
});

describe("turns", () => {
  test("go round, and back to the first one", () => {
    const game = start();
    const turns = [turnOf(game.state)];
    for (let i = 0; i < 4; i++) {
      game.next();
      turns.push(turnOf(game.state));
    }
    expect(turns).toEqual(["hero 1", "guard 1", "boss 1", "hero 2", "guard 2"]);
    for (const turn of turns.slice(0, -1).reverse()) {
      game.run("previous_turn", { from: game.state.session.turn });
      expect(turnOf(game.state)).toBe(turn);
    }
    const from = game.state.session.turn;
    expect(game.refuse("previous_turn", { from })).toEqual(refusal("first_turn"));
  });

  test("a second click or another window does not pass the turn twice", () => {
    const game = start();
    const from = game.state.session.turn;
    game.run("next_turn", { from });
    expect(game.refuse("next_turn", { from })).toEqual(refusal("changed_elsewhere"));
    expect(game.refuse("previous_turn", { from })).toEqual(refusal("changed_elsewhere"));
    expect(turnOf(game.state)).toBe("guard 1");
  });

  test("combat starts once with somebody, and ends", () => {
    const game = start();
    const from = game.state.session.turn;
    expect(game.refuse("start_combat")).toEqual(refusal("combat_already_started"));
    game.run("end_combat");
    expect(game.state.session.initiative).toEqual([]);
    expect(game.state.session).not.toHaveProperty("turn");
    expect(game.run("end_combat")).toEqual({});
    expect(game.refuse("start_combat")).toEqual(refusal("no_combatants"));
    expect(game.refuse("next_turn", { from })).toEqual(refusal("no_combat"));
    expect(game.refuse("previous_turn", { from })).toEqual(refusal("no_combat"));
  });

  test.each<[string, number, string[], string | undefined]>([
    ["the one of the turn", 1, ["guard"], "boss 1"],
    ["the last one, in its turn", 2, ["boss"], "hero 2"],
    ["the one of the turn and the next one", 1, ["guard", "boss"], "hero 2"],
    ["the one before", 1, ["hero"], "guard 1"],
    ["the one of the turn and those around it", 1, ["hero", "guard"], "boss 1"],
    ["all of them", 1, ["hero", "guard", "boss"], undefined],
  ])("who leaves passes the turn: %s", (_, passed, creatureIds, turn) => {
    const game = start();
    for (let i = 0; i < passed; i++) game.next();
    game.run("remove_combatants", { creatureIds });
    expect(turnOf(game.state)).toBe(turn);
    expect(game.run("remove_combatants", { creatureIds })).toEqual({});
  });

  test("who is deleted passes it in the same way", () => {
    const game = start();
    game.next();
    game.run("delete_creature", { creatureId: "guard" });
    expect(turnOf(game.state)).toBe("boss 1");
    game.run("delete_creature", { creatureId: "boss" });
    expect(turnOf(game.state)).toBe("hero 2");
    game.run("delete_creature", { creatureId: "hero" });
    expect(turnOf(game.state)).toBeUndefined();
  });

  test("who dies or joins keeps the turn where it is", () => {
    const game = start();
    game.next();
    game.run("remove_combatants", { creatureIds: ["hero"] });
    game.run("apply_damage", { creatureIds: ["guard"], amount: 99 });
    expect(turnOf(game.state)).toBe("guard 1");
    game.run("add_combatants", { combatants: [{ creatureId: "hero", result: 20 }] });
    expect(turnOf(game.state)).toBe("guard 1");
    game.next();
    game.next();
    expect(turnOf(game.state)).toBe("hero 2");
  });
});

describe("durations", () => {
  const add = (
    game: Game,
    holder: string,
    roundsLeft: number,
    turnOf?: string,
    countsAt?: "start",
  ) =>
    game.run("add_marker", {
      creatureIds: [holder],
      marker: {
        type: "condition",
        condition: "poisoned",
        visibility: "gm_only",
        roundsLeft,
        ...(turnOf !== undefined && { turnOf }),
        ...(countsAt && { countsAt }),
      },
    });
  const markerOf = (game: Game, id: string): StatusMarker | undefined =>
    find(game.state.creatures, id).markers.find(({ type }) => type === "condition");
  /** Passes turns until the marker goes away, and tells in whose turn and round that was. */
  const endOf = (game: Game, id: string) => {
    for (let i = 0; i < 20; i++) {
      const turn = turnOf(game.state);
      const marker = markerOf(game, id);
      game.next();
      if (markerOf(game, id)) {
        expect(game.state.lastStep?.expired).toEqual([]);
        continue;
      }
      expect(game.state.lastStep?.expired).toEqual([
        { creatureId: id, marker: { ...marker, roundsLeft: 0 } },
      ]);
      return turn;
    }
    return "never";
  };

  test.each<[string, number, [string, number, string?], string]>([
    ["one round, in the turn of the holder", 0, ["hero", 1], "hero 2"],
    ["one round, before the turn of the holder", 0, ["guard", 1], "guard 1"],
    ["one round, after the turn of the holder", 1, ["hero", 1], "hero 2"],
    ["until the end of the next turn of the caster", 0, ["boss", 1, "hero"], "hero 2"],
    ["until the end of the turn of the target", 0, ["hero", 1, "boss"], "boss 1"],
    ["three rounds", 1, ["guard", 3], "guard 4"],
    ["counted on a creature that does not exist any more", 0, ["hero", 1, "gone"], "boss 1"],
    ["the same for two rounds", 0, ["hero", 2, "gone"], "boss 2"],
  ])("%s", (_, passed, [holder, rounds, counted], end) => {
    const game = start();
    for (let i = 0; i < passed; i++) game.next();
    add(game, holder, rounds, counted);
    expect(endOf(game, holder)).toBe(end);
  });

  test("a creature out of the order counts at the end of the round", () => {
    const game = start();
    game.run("remove_combatants", { creatureIds: ["guard"] });
    add(game, "guard", 2);
    expect(endOf(game, "guard")).toBe("boss 2");
  });

  test.each(["remove_combatants", "delete_creature"] as const)(
    "a caster that leaves after its turn does not end the round twice: %s",
    (type) => {
      const game = start();
      add(game, "boss", 1, "hero");
      game.next();
      game.run(type, type === "delete_creature" ? { creatureId: "hero" } : { creatureIds: ["hero"] }); // prettier-ignore
      expect(endOf(game, "boss")).toBe("boss 2");
    },
  );

  test("a round that ends because the last one leaves counts too", () => {
    const game = start();
    game.next();
    game.next();
    add(game, "hero", 1, "gone");
    const marker = markerOf(game, "hero");
    game.run("remove_combatants", { creatureIds: ["boss"] });
    expect(game.state.lastStep?.expired).toEqual([
      { creatureId: "hero", marker: { ...marker, roundsLeft: 0 } },
    ]);
    expect(markerOf(game, "hero")).toBeUndefined();
  });

  test("going back and forward counts once", () => {
    const game = start();
    add(game, "hero", 3, "guard");
    game.next();
    game.next();
    const { state } = game;
    expect(markerOf(game, "hero")).toMatchObject({ roundsLeft: 2 });
    for (let i = 0; i < 2; i++) game.run("previous_turn", { from: game.state.session.turn });
    expect(turnOf(game.state)).toBe("hero 1");
    game.next();
    game.next();
    expect(game.state.creatures).toEqual(state.creatures);
  });

  test("nothing counts outside combat, and the next one starts from the first turn", () => {
    const game = start();
    add(game, "hero", 1);
    expect(markerOf(game, "hero")).toHaveProperty("addedInTurn");
    game.run("end_combat");
    expect(markerOf(game, "hero")).toMatchObject({ roundsLeft: 1 });
    game.run("add_combatants", { combatants: [{ creatureId: "hero", result: 1 }] });
    game.run("start_combat");
    expect(endOf(game, "hero")).toBe("hero 1");
  });

  test("who is at 0 hit points stays unconscious when a spell ends", () => {
    const game = start();
    const marker = { type: "condition", condition: "unconscious", visibility: "gm_only", roundsLeft: 1 }; // prettier-ignore
    game.run("add_marker", { creatureIds: ["guard", "hero"], marker });
    game.run("apply_damage", { creatureIds: ["hero"], amount: 9 });
    for (let i = 0; i < 4; i++) game.next();
    expect(markerOf(game, "hero")).toMatchObject({ condition: "unconscious", fromFall: true });
    expect(markerOf(game, "guard")).toBeUndefined();
    game.run("apply_healing", { creatureIds: ["hero"], amount: 1 });
    expect(find(game.state.creatures, "hero").markers).toMatchObject([{ condition: "prone" }]);
  });

  // `endOf` names the turn that ends when the marker goes away: the next one is starting.
  test.each<[string, number, [string, number, string?], string]>([
    ["of the caster, added in its turn", 0, ["boss", 1, "hero"], "boss 1"],
    ["of the target, later in the round", 0, ["boss", 1], "guard 1"],
    ["for two rounds", 1, ["hero", 2, "guard"], "hero 3"],
    ["of who does not exist any more", 0, ["hero", 1, "gone"], "boss 1"],
  ])("until the start of the turn %s", (_, passed, [holder, rounds, counted], end) => {
    const game = start();
    for (let i = 0; i < passed; i++) game.next();
    add(game, holder, rounds, counted, "start");
    expect(endOf(game, holder)).toBe(end);
  });

  test("a start counts once when the GM goes back, and at the start of combat", () => {
    const game = start();
    add(game, "boss", 2, "guard", "start");
    game.next();
    const { creatures } = game.state;
    game.run("previous_turn", { from: game.state.session.turn });
    game.next();
    expect(game.state.creatures).toEqual(creatures);

    game.run("end_combat");
    const combatants = [{ creatureId: "guard", result: 3 }];
    game.run("add_combatants", { combatants });
    game.run("start_combat");
    expect(game.state.lastStep?.expired).toHaveLength(1);
  });

  test.each(["start", undefined] as const)(
    "who leaves after its turn and comes back counts once a round, at its %s",
    (countsAt) => {
      const game = start();
      add(game, "boss", 1, "hero", countsAt);
      game.next();
      game.run("remove_combatants", { creatureIds: ["hero"] });
      game.run("add_combatants", { combatants: [{ creatureId: "hero", result: 20 }] });
      expect(endOf(game, "boss")).toBe(countsAt ? "boss 1" : "hero 2");
    },
  );

  test("what a deletion ends goes away with the next turn, which tells it", () => {
    const game = start();
    add(game, "hero", 1, "guard", "start");
    game.run("delete_creature", { creatureId: "hero" });
    expect(turnOf(game.state)).toBe("guard 1");
    add(game, "boss", 1, "boss", "start");
    game.run("delete_creature", { creatureId: "guard" });
    expect(markerOf(game, "boss")).toMatchObject({ roundsLeft: 0 });
    game.next();
    expect(markerOf(game, "boss")).toBeUndefined();
    expect(game.state.lastStep?.expired).toHaveLength(1);
  });
});
