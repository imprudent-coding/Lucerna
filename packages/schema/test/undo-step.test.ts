import { expect, test } from "vitest";
import { parseEntity, stepSummarySchema, undoStepSchema } from "../src/index.ts";
import * as valid from "./entity-fixtures.ts";

const summary = {
  id: 12,
  command: "next_turn",
  creatureIds: ["k1"],
  expired: [{ creatureId: "k1", marker: valid.character.markers[1] }],
};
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
  fog: { sceneId: "s1", exploration: valid.exploration },
};

test("a step keeps how things were, and its summary does not", () => {
  const step = { ...summary, before };
  expect(parseEntity(undoStepSchema, step)).toEqual({ ok: true, entity: step });
  const bare = { ...summary, before: { combat: { initiative: [] }, fog: { sceneId: "s1" } } };
  expect(parseEntity(undoStepSchema, bare)).toEqual({ ok: true, entity: bare });
  expect(parseEntity(stepSummarySchema, summary)).toEqual({ ok: true, entity: summary });
  expect(parseEntity(stepSummarySchema, step).ok).toBe(false);
});

test.each([
  ["a command that is not undone here", { command: "edit_scene" }],
  ["an undo", { command: "undo" }],
  ["no revision", { id: 0 }],
  ["a creature twice", { before: { creatures: [{ creatureId: "k1" }, { creatureId: "k1" }] } }],
  ["a whole creature", { before: { creatures: [valid.character] } }],
])("refuses %s", (_, change) => {
  expect(parseEntity(undoStepSchema, { ...summary, before, ...change }).ok).toBe(false);
});

test("a step can change more creatures than a command names", () => {
  const creatures = Array.from({ length: 501 }, (_, index) => ({ creatureId: `k${index}` }));
  expect(parseEntity(undoStepSchema, { ...summary, before: { creatures } }).ok).toBe(true);
});
