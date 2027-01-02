import type { Creature, HitPoints, StatusMarker, TableState } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import { playersView } from "../src/index.ts";
import { find, Game, tableState } from "./fixtures.ts";
import { makeRandom } from "./random-commands.ts";

const FALLEN = ["unconscious", "prone"];

/** A short name of each marker, such as `down 0/1`, `prone` or `exhaustion 2`. */
function describeMarker(marker: StatusMarker): string {
  switch (marker.type) {
    case "condition":
      return marker.condition;
    case "exhaustion":
      return `exhaustion ${marker.level}`;
    case "down":
      return `down ${marker.deathSaves.successes}/${marker.deathSaves.failures}`;
    case "custom":
      return marker.name;
    default:
      return marker.type;
  }
}
const markersOf = (state: TableState, id = "hero") =>
  find(state.creatures, id).markers.map(describeMarker).sort();

const everyone = { visibility: "everyone" } as const;
const down = (successes: number, failures: number): StatusMarker => ({
  ...everyone,
  type: "down",
  deathSaves: { successes, failures },
});
const condition = (name: "unconscious" | "prone" | "stunned" | "poisoned"): StatusMarker => ({
  ...everyone,
  type: "condition",
  condition: name,
});
const fall: StatusMarker = { ...condition("unconscious"), fromFall: true };
const plain = (type: "stable" | "dead" | "concentration"): StatusMarker => ({ ...everyone, type });
const exhaustion = (level: number): StatusMarker => ({ ...everyone, type: "exhaustion", level });

/** A table where the hero, or the guard, is like this. */
function gameWith(
  [current, max, temporary]: [number, number, number],
  markers: StatusMarker[] = [],
  kind: Creature["kind"] = "character",
) {
  const state = tableState();
  const creature = find(state.creatures, kind === "character" ? "hero" : "guard");
  creature.hitPoints = { current, max, temporary };
  creature.markers = markers;
  const game = new Game(state);
  return {
    game,
    id: creature.id,
    after: () => {
      const { hitPoints } = find(game.state.creatures, creature.id);
      const { current, max, temporary } = hitPoints;
      return { hitPoints: [current, max, temporary], markers: markersOf(game.state, creature.id) };
    },
  };
}

type Numbers = [number, number, number];
type Case = [name: string, before: [Numbers, StatusMarker[]?], amount: number, after: [Numbers, string[]]]; // prettier-ignore

describe("damage", () => {
  test.each<Case>([
    ["takes hit points", [[7, 10, 0]], 3, [[4, 10, 0], []]],
    ["takes temporary ones first", [[7, 10, 5]], 3, [[7, 10, 2], []]],
    ["goes on after them", [[7, 10, 5]], 8, [[4, 10, 0], []]],
    [
      "to 0 makes a character fall",
      [[7, 10, 0]],
      7,
      [
        [0, 10, 0],
        ["down 0/0", ...FALLEN],
      ],
    ],
    ["one less than the maximum left over", [[7, 10, 0]], 16, [[0, 10, 0], ["down 0/0", ...FALLEN]]], // prettier-ignore
    ["the maximum left over kills", [[7, 10, 0]], 17, [[0, 10, 0], ["dead"]]],
    ["temporary ones do not count as left over", [[7, 10, 5]], 21, [[0, 10, 0], ["down 0/0", ...FALLEN]]], // prettier-ignore
    ["a maximum of 1", [[1, 1, 0]], 2, [[0, 1, 0], ["dead"]]],
    ["at 0 is a failure", [[0, 10, 0], [down(2, 0), fall]], 1, [[0, 10, 0], ["down 2/1", "unconscious"]]], // prettier-ignore
    [
      "at 0, the third failure kills",
      [
        [0, 10, 0],
        [down(2, 2), fall],
      ],
      1,
      [[0, 10, 0], ["dead"]],
    ],
    ["at 0, as much as the maximum kills", [[0, 10, 0], [down(0, 0), fall]], 10, [[0, 10, 0], ["dead"]]], // prettier-ignore
    ["at 0, one less does not", [[0, 10, 0], [down(0, 0), fall]], 9, [[0, 10, 0], ["down 0/1", "unconscious"]]], // prettier-ignore
    ["at 0, absorbed, is still a failure", [[0, 10, 5], [down(0, 0), fall]], 3, [[0, 10, 2], ["down 0/1", "unconscious"]]], // prettier-ignore
    ["ends stable", [[0, 10, 0], [plain("stable"), fall]], 4, [[0, 10, 0], ["down 0/1", "unconscious"]]], // prettier-ignore
    [
      "at 0 without a state",
      [[0, 10, 0]],
      4,
      [
        [0, 10, 0],
        ["down 0/1", ...FALLEN],
      ],
    ],
    ["does nothing to the dead", [[0, 10, 3], [plain("dead")]], 4, [[0, 10, 3], ["dead"]]],
    ["leaves concentration", [[7, 10, 0], [plain("concentration")]], 3, [[4, 10, 0], ["concentration"]]], // prettier-ignore
    ["ends concentration at 0", [[7, 10, 0], [plain("concentration")]], 7, [[0, 10, 0], ["down 0/0", ...FALLEN]]], // prettier-ignore
    ["ends the concentration of the dead", [[7, 10, 0], [plain("concentration")]], 99, [[0, 10, 0], ["dead"]]], // prettier-ignore
  ])("%s", (_, [numbers, markers], amount, [hitPoints, names]) => {
    const { game, id, after } = gameWith(numbers, markers);
    game.run("apply_damage", { creatureIds: [id], amount });
    expect(after()).toEqual({ hitPoints, markers: names.sort() });
  });

  test.each<Case>([
    ["wounds a monster", [[7, 10, 2]], 3, [[6, 10, 0], []]],
    ["to 0 kills a monster", [[7, 10, 0], [plain("concentration")]], 7, [[0, 10, 0], ["dead"]]],
    ["at 0, a monster that the GM keeps alive fails", [[0, 10, 0], [down(0, 1)]], 1, [[0, 10, 0], ["down 0/2"]]], // prettier-ignore
    ["at 0 without a state, a monster dies", [[0, 10, 0]], 1, [[0, 10, 0], ["dead"]]],
  ])("%s", (_, [numbers, markers], amount, [hitPoints, names]) => {
    const { game, id, after } = gameWith(numbers, markers, "monster");
    game.run("apply_damage", { creatureIds: [id], amount });
    expect(after()).toEqual({ hitPoints, markers: names.sort() });
  });

  test("hurts several creatures together, or none if one is missing", () => {
    const game = new Game();
    const before = game.state;
    const error = { code: "not_found", params: { of: "creature", id: "nobody" } };
    expect(game.refuse("apply_damage", { creatureIds: ["hero", "nobody"], amount: 4 })).toEqual(error); // prettier-ignore
    expect(game.state).toBe(before);
    game.run("apply_damage", { creatureIds: ["hero", "guard"], amount: 4 });
    const numbers = game.state.creatures.map(({ hitPoints }) => hitPoints.current);
    expect(numbers).toEqual([5, 5, 7]);
  });
});

describe("healing", () => {
  const asleep = condition("unconscious");
  test.each<Case>([
    ["stops at the maximum", [[7, 10, 2]], 9, [[10, 10, 2], []]],
    ["wakes up who is down, still prone", [[0, 10, 0], [down(2, 2), fall, condition("prone")]], 1, [[1, 10, 0], ["prone"]]], // prettier-ignore
    [
      "wakes up who is stable",
      [
        [0, 10, 0],
        [plain("stable"), fall],
      ],
      4,
      [[4, 10, 0], []],
    ],
    ["does not end another unconsciousness", [[0, 10, 0], [down(0, 0), asleep]], 4, [[4, 10, 0], ["unconscious"]]], // prettier-ignore
    ["does nothing to the dead", [[0, 10, 0], [plain("dead")]], 4, [[0, 10, 0], ["dead"]]],
  ])("%s", (_, [numbers, markers], amount, [hitPoints, names]) => {
    const { game, id, after } = gameWith(numbers, markers);
    game.run("apply_healing", { creatureIds: [id], amount });
    expect(after()).toEqual({ hitPoints, markers: names });
  });

  test("keeps asleep who was asleep before falling", () => {
    const { game, id, after } = gameWith([5, 10, 0], [asleep]);
    game.run("apply_damage", { creatureIds: [id], amount: 5 });
    expect(after().markers).toEqual(["down 0/0", "prone", "unconscious"]);
    game.run("apply_healing", { creatureIds: [id], amount: 5 });
    expect(after().markers).toEqual(["prone", "unconscious"]);
  });
});

describe("hit points by hand", () => {
  test.each<Case>([
    ["leave the temporary ones", [[7, 10, 2]], 3, [[3, 10, 2], []]],
    ["bring back the dead", [[0, 10, 0], [plain("dead")]], 1, [[1, 10, 0], []]],
    ["do not bring back who died of exhaustion", [[4, 10, 0], [exhaustion(6), plain("dead")]], 9, [[9, 10, 0], ["dead", "exhaustion 6"]]], // prettier-ignore
    [
      "wake up",
      [
        [0, 10, 0],
        [down(1, 1), fall],
      ],
      1,
      [[1, 10, 0], []],
    ],
    [
      "at 0 make a character fall",
      [[7, 10, 2]],
      0,
      [
        [0, 10, 2],
        ["down 0/0", ...FALLEN],
      ],
    ],
    ["at 0 again change nothing", [[0, 10, 0], [down(1, 2), fall]], 0, [[0, 10, 0], ["down 1/2", "unconscious"]]], // prettier-ignore
  ])("%s", (_, [numbers, markers], current, [hitPoints, names]) => {
    const { game, id, after } = gameWith(numbers, markers);
    game.run("set_hit_points", { creatureId: id, current });
    expect(after()).toEqual({ hitPoints, markers: names.sort() });
  });

  test("more than the maximum are refused, and 0 kills a monster", () => {
    const game = new Game();
    expect(game.refuse("set_hit_points", { creatureId: "guard", current: 11 })).toMatchObject({
      code: "invalid_message",
      params: { errors: [{ code: "out_of_range" }] },
    });
    game.run("set_hit_points", { creatureId: "guard", current: 0 });
    expect(markersOf(game.state, "guard")).toContain("dead");
  });

  test("temporary ones replace those that there were, and wake up nobody", () => {
    const { game, id, after } = gameWith([0, 10, 8], [down(0, 1), fall]);
    game.run("set_temporary_hit_points", { creatureIds: [id], amount: 5 });
    expect(after()).toEqual({ hitPoints: [0, 10, 5], markers: ["down 0/1", "unconscious"] });
  });
});

describe("death saves", () => {
  test.each<[string, [number, number], string[]]>([
    ["are kept", [2, 1], ["down 2/1", "unconscious"]],
    ["can be cleared", [0, 0], ["down 0/0", "unconscious"]],
    ["three successes make stable", [3, 2], ["stable", "unconscious"]],
    ["three failures kill", [1, 3], ["dead"]],
    ["three of both kill", [3, 3], ["dead"]],
  ])("%s", (_, [successes, failures], names) => {
    const { game, id, after } = gameWith([0, 10, 0], [down(1, 1), fall]);
    game.run("set_death_saves", { creatureId: id, successes, failures });
    expect(after()).toEqual({ hitPoints: [0, 10, 0], markers: names });
  });

  test.each([[[]], [[plain("stable")]], [[plain("dead")]]])(
    "are only for who is down",
    (markers) => {
      const { game, id } = gameWith([0, 10, 0], markers);
      expect(game.refuse("set_death_saves", { creatureId: id, successes: 1, failures: 0 })).toEqual(
        {
          code: "not_applicable",
          params: { reason: "not_down", id },
        },
      );
    },
  );
});

describe("markers", () => {
  const add = (marker: object, ...before: StatusMarker[]) => {
    const { game, id, after } = gameWith([7, 10, 0], before);
    game.run("add_marker", { creatureIds: [id], marker: { ...everyone, ...marker } });
    return after();
  };

  test.each(["stunned", "unconscious", "paralyzed", "petrified", "incapacitated"])(
    "%s ends concentration, and is stored alone",
    (name) => {
      const after = add({ type: "condition", condition: name }, plain("concentration"));
      expect(after.markers).toEqual([name]);
    },
  );

  test("another condition leaves concentration, and is there once", () => {
    const after = add(condition("poisoned"), plain("concentration"), condition("poisoned"));
    expect(after.markers).toEqual(["concentration", "poisoned"]);
  });

  test("the sixth level of exhaustion kills, and leaves the hit points", () => {
    const after = add(exhaustion(6), exhaustion(5), plain("concentration"));
    expect(after).toEqual({ hitPoints: [7, 10, 0], markers: ["dead", "exhaustion 6"] });
    expect(add(exhaustion(5)).markers).toEqual(["exhaustion 5"]);
  });

  test("down and stable take the hit points away, and dead does not", () => {
    expect(add(down(0, 1))).toEqual({
      hitPoints: [0, 10, 0],
      markers: ["down 0/1", "prone", "unconscious"],
    });
    expect(add(plain("stable"))).toEqual({
      hitPoints: [0, 10, 0],
      markers: ["prone", "stable", "unconscious"],
    });
    expect(add(plain("dead"))).toEqual({ hitPoints: [7, 10, 0], markers: ["dead"] });
  });

  test("the GM brings back the dead as stable, or without a state for the healing", () => {
    const { game, id, after } = gameWith([0, 10, 0], [plain("dead")]);
    game.run("add_marker", { creatureIds: [id], marker: plain("stable") });
    expect(after().markers).toEqual(["prone", "stable", "unconscious"]);
    game.undo();
    game.run("remove_marker", { creatureIds: [id], marker: { type: "dead" } });
    game.run("apply_healing", { creatureIds: [id], amount: 2 });
    expect(after()).toEqual({ hitPoints: [2, 10, 0], markers: [] });
  });

  test("a new custom marker is the same on all, and one command removes it", () => {
    const game = new Game();
    const marker = { type: "custom", name: "Marked", color: "#00aa00", ...everyone };
    const creatureIds = ["hero", "guard"];
    game.run("add_marker", { creatureIds, marker });
    const added = game.state.creatures.map(({ markers }) => markers.find(({ type, ...rest }) => type === "custom" && "name" in rest && rest.name === "Marked")); // prettier-ignore
    expect(added[0]).toMatchObject(marker);
    expect(added[1]).toEqual(added[0]);
    expect(added[2]).toBeUndefined();
    const id = added[0]?.type === "custom" ? added[0].id : "";
    game.run("add_marker", { creatureIds: ["hero"], marker: { ...marker, id, name: "Other" } });
    expect(markersOf(game.state)).toContain("Other");
    expect(markersOf(game.state)).not.toContain("Marked");
    game.run("remove_marker", { creatureIds, marker: { type: "custom", id } });
    expect(game.state.creatures.map(({ markers }) => markers.length)).toEqual([1, 1, 1]);
    expect(game.refuse("add_marker", { creatureIds, marker: { ...marker, id: "chosen" } })).toEqual(
      {
        code: "not_found",
        params: { of: "marker", id: "chosen" },
      },
    );
  });

  test("only the marker named is removed, and a second time changes nothing", () => {
    const { game, id, after } = gameWith([0, 10, 0], [down(1, 0), fall]);
    const marker = { type: "stable" };
    expect(game.run("remove_marker", { creatureIds: [id], marker })).toEqual({});
    game.run("remove_marker", { creatureIds: [id], marker: { type: "down" } });
    expect(after().markers).toEqual(["unconscious"]);
    expect(game.run("remove_marker", { creatureIds: [id], marker: { type: "down" } })).toEqual({});
  });
});

describe("rests", () => {
  const withCards = (numbers: Numbers, markers: StatusMarker[]) => {
    const { game, id } = gameWith(numbers, markers);
    const hero = find(game.state.creatures, id);
    const card = (cardId: string, recovery: "short_rest" | "long_rest") => ({
      id: cardId,
      name: cardId,
      text: "",
      uses: { remaining: 0, max: 3, recovery },
    });
    hero.quickCards = [card("short", "short_rest"), card("long", "long_rest"), { id: "free", name: "Free", text: "" }]; // prettier-ignore
    return (rest: string) => {
      game.run("take_rest", { creatureIds: [id, "boss"], rest });
      const { hitPoints, quickCards } = find(game.state.creatures, id);
      const { current, temporary }: HitPoints = hitPoints;
      const uses = quickCards.map(({ uses }) => uses?.remaining);
      return { current, temporary, uses, markers: markersOf(game.state, id) };
    };
  };

  test.each<[string, string, Numbers, StatusMarker[], object]>([
    ["a short one", "short_rest", [4, 10, 2], [exhaustion(2)], { current: 4, temporary: 2, uses: [3, 0, undefined], markers: ["exhaustion 2"] }], // prettier-ignore
    ["a long one", "long_rest", [4, 10, 2], [exhaustion(2)], { current: 10, temporary: 0, uses: [3, 3, undefined], markers: ["exhaustion 1"] }], // prettier-ignore
    ["a long one at the first level", "long_rest", [4, 10, 2], [exhaustion(1)], { current: 10, temporary: 0, uses: [3, 3, undefined], markers: [] }], // prettier-ignore
    ["a long one at 0 hit points", "long_rest", [0, 10, 0], [plain("stable"), fall], { current: 0, temporary: 0, uses: [0, 0, undefined], markers: ["stable", "unconscious"] }], // prettier-ignore
    ["a long one when dead with hit points left", "long_rest", [4, 10, 0], [plain("dead"), exhaustion(6)], { current: 4, temporary: 0, uses: [0, 0, undefined], markers: ["dead", "exhaustion 6"] }], // prettier-ignore
    ["a short one when dead", "short_rest", [0, 10, 0], [plain("dead")], { current: 0, temporary: 0, uses: [0, 0, undefined], markers: ["dead"] }], // prettier-ignore
  ])("%s", (_, rest, numbers, markers, after) => {
    expect(withCards(numbers, markers)(rest)).toEqual(after);
  });
});

describe("what only the GM sees", () => {
  const hidden = { visibility: "gm_only" } as const;
  /** What the players see on the creature. */
  const seenOn = (state: TableState, id: string) => {
    const view = playersView(state);
    if (view.stage !== "table") throw new Error("The table is not shown");
    return view.creatures.find((creature) => creature.id === id)?.markers;
  };
  const hide = (...markers: StatusMarker[]) => markers.map((marker) => ({ ...marker, ...hidden }));

  test.each(["down", "stable"] as const)("%s falls in secret", (type) => {
    const { game, id, after } = gameWith([7, 10, 0]);
    const marker = type === "down" ? down(0, 0) : plain("stable");
    game.run("add_marker", { creatureIds: [id], marker: { ...marker, ...hidden } });
    expect(after().markers).toHaveLength(3);
    expect(seenOn(game.state, id)).toEqual([]);
  });

  test.each(["down", "stable"] as const)("%s, once shown, stays so at the next blows", (type) => {
    const { game, id } = gameWith([0, 10, 0], hide(down(0, 0), fall));
    const marker = type === "down" ? down(0, 0) : plain("stable");
    const damage = (amount: number) => game.run("apply_damage", { creatureIds: [id], amount });
    game.run("add_marker", { creatureIds: [id], marker });
    damage(1);
    expect(seenOn(game.state, id)).toEqual([expect.objectContaining({ type: "down" })]);
    damage(99);
    expect(seenOn(game.state, id)).toEqual([expect.objectContaining({ type: "dead" })]);
  });

  test.each<[string, StatusMarker[], string, object]>([
    ["a great blow", hide(down(0, 0), fall), "apply_damage", { amount: 99 }],
    ["a blow without the state, which the GM removed", hide(fall), "apply_damage", { amount: 1 }],
    ["a blow to who is stable", hide(plain("stable"), fall), "apply_damage", { amount: 1 }],
    ["the sixth level", [], "add_marker", { marker: { ...exhaustion(6), ...hidden } }],
  ])("%s has an effect in secret", (_, markers, type, fields) => {
    const { game, id } = gameWith([0, 10, 0], markers);
    game.run(type as "apply_damage", { creatureIds: [id], ...fields });
    expect(game.state.lastStep).toBeDefined();
    expect(seenOn(game.state, id)).toEqual([]);
  });

  test.each(Array.from({ length: 40 }, (_, seed) => seed))(
    "gives nothing visible, whatever follows, seed %i",
    (seed) => {
      const random = makeRandom(seed);
      const state = tableState();
      for (const creature of state.creatures) creature.markers = [];
      const game = new Game(state);
      const creatureIds = ["hero", "guard"];
      const save = () => random.pick([0, 1, 2, 3], 0);
      for (let i = 0; i < 150; i++) {
        const id = random.pick(creatureIds, "");
        const { current } = find(game.state.creatures, id).hitPoints;
        const markers = [down(save(), save()), plain("stable"), plain("dead"), exhaustion(6), exhaustion(2), condition("unconscious"), condition("prone")]; // prettier-ignore
        const marker = {
          ...random.pick(markers, plain("stable")),
          ...hidden,
          ...(random.chance(0.5) && { roundsLeft: 1 }),
        };
        const ref = random.pick<object>([{ type: "down" }, { type: "dead" }, { type: "exhaustion" }], {}); // prettier-ignore
        const act = random.pick<() => unknown>(
          [
            () => game.run("add_marker", { creatureIds: [id], marker }),
            () => game.run("add_marker", { creatureIds: [id], marker }),
            () => game.run("remove_marker", { creatureIds: [id], marker: ref }),
            // A healthy creature that falls does so in front of everybody.
            () => current === 0 && find(game.state.creatures, id).markers.some((item) => item.fromFall || item.type === "down" || item.type === "stable") && game.run("apply_damage", { creatureIds: [id], amount: 1 + save() * 6 }), // prettier-ignore
            () => game.run("apply_healing", { creatureIds: [id], amount: 3 }),
            () => game.next(),
          ],
          () => {},
        );
        act();
        for (const creatureId of creatureIds) expect(seenOn(game.state, creatureId)).toEqual([]);
      }
    },
  );
});

describe("states at 0 hit points", () => {
  test("unconscious added by hand to who fell does not stop the healing", () => {
    const { game, id, after } = gameWith([0, 10, 0], [down(0, 0), fall]);
    const marker = { ...condition("unconscious"), visibility: "gm_only", roundsLeft: 3 };
    game.run("add_marker", { creatureIds: [id], marker });
    game.run("apply_healing", { creatureIds: [id], amount: 1 });
    expect(after().markers).toEqual([]);
  });

  test.each([down(1, 1), plain("stable"), plain("dead")])("$type has no duration", (marker) => {
    const { game, id } = gameWith([7, 10, 0]);
    const timed = { ...marker, roundsLeft: 1, turnOf: "boss", countsAt: "start" };
    game.run("add_marker", { creatureIds: [id], marker: timed });
    expect(find(game.state.creatures, id).markers).toContainEqual(marker);
  });

  test("who died of exhaustion stays dead until its level is lower", () => {
    const { game, id, after } = gameWith([4, 10, 0], [exhaustion(6), plain("dead")]);
    const add = (marker: StatusMarker) => game.run("add_marker", { creatureIds: [id], marker });
    expect(add(plain("stable"))).toEqual({});
    expect(add(down(0, 0))).toEqual({});
    add(exhaustion(5));
    add(plain("stable"));
    expect(after().markers).toEqual(["exhaustion 5", "prone", "stable", "unconscious"]);
  });

  test("they fit on a creature with as many custom markers as it can have", () => {
    const custom = Array.from({ length: 100 }, (_, index): StatusMarker => ({ type: "custom", id: `m${index}`, name: "M", color: "#00aa00", ...everyone })); // prettier-ignore
    const { game, id } = gameWith([7, 10, 0], custom);
    const marker = { type: "custom", name: "More", color: "#00aa00", ...everyone };
    expect(game.refuse("add_marker", { creatureIds: [id], marker })).toMatchObject({
      code: "invalid_message",
      params: { errors: [{ code: "out_of_range", params: { of: "count", max: 100 } }] },
    });
    game.run("apply_damage", { creatureIds: [id, "guard"], amount: 7 });
    expect(find(game.state.creatures, id).markers).toHaveLength(103);
  });
});

test("damage asks who still concentrates for a check, with half of it or 10", () => {
  const { game, id } = gameWith([40, 80, 30], [plain("concentration")]);
  const checksAfter = (amount: number) => {
    game.run("apply_damage", { creatureIds: [id, "guard"], amount });
    return game.state.lastStep?.concentrationChecks;
  };
  expect(checksAfter(21)).toEqual([{ creatureId: id, difficulty: 10 }]);
  expect(checksAfter(23)).toEqual([{ creatureId: id, difficulty: 11 }]);
  expect(checksAfter(26)).toBeUndefined();
  game.undo();
  expect(game.state.lastStep?.concentrationChecks).toEqual([{ creatureId: id, difficulty: 11 }]);
});
