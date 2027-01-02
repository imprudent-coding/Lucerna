import { expect, test } from "vitest";
import { parseEntity, stepSummarySchema, undoStepSchema } from "../src/index.ts";
import * as valid from "./entity-fixtures.ts";

const summary = {
  id: 12,
  command: "next_turn",
  creatureIds: ["k1"],
  concentrationChecks: [{ creatureId: "k1", difficulty: 14 }],
  amount: 8,
  expired: [{ creatureId: "k1", marker: valid.character.markers[1] }],
};
const cells = { sceneId: "s1", cellSize: 20, columns: 5, rows: 2 };
const before = {
  creatures: [
    {
      creatureId: "k1",
      hitPoints: valid.character.hitPoints,
      markers: valid.character.markers,
      uses: [{ cardId: "q1", remaining: 1 }],
    },
  ],
  combat: { initiative: valid.session.initiative, turn: valid.session.turn },
  fog: { ...cells, covered: "/8A=", revealed: null },
};

test("a step keeps how things were, and its summary does not", () => {
  const step = { ...summary, before };
  expect(parseEntity(undoStepSchema, step)).toEqual({ ok: true, entity: step });
  const bare = {
    ...summary,
    before: { combat: { initiative: [] }, fog: { ...cells, seen: "/8A=" } },
  };
  expect(parseEntity(undoStepSchema, bare)).toEqual({ ok: true, entity: bare });
  expect(parseEntity(stepSummarySchema, summary)).toEqual({ ok: true, entity: summary });
  expect(parseEntity(stepSummarySchema, step).ok).toBe(false);
});

test.each([
  ["a command that is not undone here", { command: "edit_scene" }],
  ["an undo", { command: "undo" }],
  ["no revision", { id: 0 }],
  ["a creature twice", { before: { creatures: [{ creatureId: "k1" }, { creatureId: "k1" }] } }],
  ["a whole exploration", { before: { fog: { exploration: valid.exploration } } }],
  ["a mask of another size", { before: { fog: { ...cells, covered: "/8AAAAA=" } } }],
  ["no mask for what was explored", { before: { fog: { ...cells, seen: null } } }],
  ["a check that is too easy", { concentrationChecks: [{ creatureId: "k1", difficulty: 9 }] }],
  [
    "two checks of a creature",
    { concentrationChecks: Array(2).fill({ creatureId: "k1", difficulty: 10 }) },
  ],
  ["an amount that no command gives", { amount: -1 }],
  ["a whole creature", { before: { creatures: [valid.character] } }],
])("refuses %s", (_, change) => {
  expect(parseEntity(undoStepSchema, { ...summary, before, ...change }).ok).toBe(false);
});

test("a step saved before the amounts is still good", () => {
  const old: Record<string, unknown> = { ...summary, before };
  delete old.amount;
  expect(parseEntity(undoStepSchema, old).ok).toBe(true);
});

test("a step can change more creatures than a command names", () => {
  const creatures = Array.from({ length: 501 }, (_, index) => ({ creatureId: `k${index}` }));
  expect(parseEntity(undoStepSchema, { ...summary, before: { creatures } }).ok).toBe(true);
});
