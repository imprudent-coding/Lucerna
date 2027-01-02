import {
  changesSchema,
  commandSchema,
  parseCommand,
  playersViewSchema,
  tableStateSchema,
  type CommandType,
  type TableState,
} from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import { applyChanges, playersFileIds, playersView, Sight, summarizeStep } from "../src/index.ts";
import { Game, SECRET } from "./fixtures.ts";
import { makeRandom, randomFields } from "./random-commands.ts";

/** Long random sequences of valid and invalid commands, from the same seeds each time. */
const SEEDS = 20;
const STEPS = 400;

/** Each list of ids has no repetition, and each reference between entities has its target. */
function expectConsistent(state: TableState): void {
  expect(tableStateSchema.safeParse(state).error).toBeUndefined();
  const { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations } = state;
  const ids = [...scenes, ...creatures, ...monsterTemplates, ...tokens].map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  const sceneIds = new Set(scenes.map(({ id }) => id));
  const creatureIds = new Set(creatures.map(({ id }) => id));

  const toScenes = [
    ...(session.sceneId === undefined ? [] : [session.sceneId]),
    ...campaign.tips.flatMap((tip) => (tip.scope === "scene" ? [tip.sceneId] : [])),
    ...[...tokens, ...explorations].map(({ sceneId }) => sceneId),
  ];
  const toCreatures = [
    ...[...tokens, ...session.initiative].map(({ creatureId }) => creatureId),
    ...session.knownCreatureIds,
    ...scenes.flatMap(({ effects }) => effects.flatMap((effect) => effect.attachedCreatureId ?? [])),
  ]; // prettier-ignore
  expect(toScenes.filter((id) => !sceneIds.has(id))).toEqual([]);
  expect(toCreatures.filter((id) => !creatureIds.has(id))).toEqual([]);
  expect(state.scene).toBe(scenes.find(({ id }) => id === session.sceneId));
  expect(state.exploration).toBe(explorations.find(({ sceneId }) => sceneId === session.sceneId));
  if (session.sceneId === undefined) expect(session.framing).toBeUndefined();
}

/** Checks the view against what is visible, worked out here without using its code. */
function expectNoSecret(state: TableState, sight: Sight): void {
  const text = JSON.stringify(playersView(state));
  // What was computed before changes nothing, and neither does learning again what was just learned.
  expect(JSON.stringify(playersView(state, sight))).toBe(text);
  const view = JSON.parse(text) as unknown;
  const { data, error } = playersViewSchema.safeParse(view);
  expect(error).toBeUndefined();
  const json = JSON.stringify(view);
  expect(json).not.toContain(SECRET);
  expect(json).not.toContain("secret_door");
  if (!data) return;

  const files = playersFileIds(data);
  const { curtain, preparedSceneId, visionMode } = state.session;
  const preparedFile = state.scenes.find(({ id }) => id === preparedSceneId)?.image.fileId;
  if (curtain.lowered) {
    // While the screen is frozen, not even what it could load in advance.
    const toLoad = visionMode === "frozen" ? [] : [state.scene?.image.fileId, preparedFile];
    const expected = [curtain.imageId, ...toLoad].filter((id) => id !== undefined);
    expect([...files].sort()).toEqual([...new Set(expected)].sort());
    return;
  }
  if (data.stage !== "table") {
    expect(visionMode).toBe("frozen");
    expect(files.size).toBe(0);
    return;
  }
  const { sceneId, knownCreatureIds } = state.session;
  const shown = state.tokens.filter((token) => token.sceneId === sceneId && !token.hidden);
  const inView = state.creatures.filter(
    ({ id, kind }) =>
      shown.some(({ creatureId }) => creatureId === id) ||
      (kind === "character" &&
        state.session.initiative.some(({ creatureId }) => creatureId === id) &&
        state.tokens.every((token) => token.creatureId !== id || (token.sceneId !== sceneId && !token.hidden))), // prettier-ignore
  );
  const texts = new Set(listTexts(view));
  const outside = [
    ...state.scenes.map(({ id }) => id),
    ...state.tokens.filter((token) => !shown.includes(token)).map(({ id }) => id),
    ...state.creatures.filter((item) => !inView.includes(item)).flatMap(({ id, name }) => [id, name]), // prettier-ignore
    ...state.monsterTemplates.flatMap(({ id, name }) => [id, name]),
  ];
  const publicNames = new Set(inView.map(({ name }) => name));
  expect(outside.filter((text) => texts.has(text) && !publicNames.has(text))).toEqual([]);
  const expected = inView.flatMap(
    (creature) =>
      creature.appearances.find(({ id }) => id === creature.activeAppearanceId)?.imageId ?? [],
  );
  if (state.scene) expected.push(state.scene.image.fileId);
  if (preparedFile !== undefined) expected.push(preparedFile);
  if (visionMode === "everything") {
    expect([...files].sort()).toEqual([...new Set(expected)].sort());
    return;
  }
  expect([...files].filter((id) => !expected.includes(id))).toEqual([]);
  const withToken = new Set(data.scene?.tokens.map(({ creatureId }) => creatureId));
  for (const creature of data.creatures) {
    if (creature.kind === "character") continue;
    expect(knownCreatureIds).toContain(creature.id);
    if (withToken.has(creature.id)) continue;
    expect(Object.keys(creature).sort()).toEqual(["id", "kind", "markers", "name"]);
    expect(creature.markers).toEqual([]);
  }
}

function listTexts(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(listTexts) : [];
}

describe("any sequence of commands", () => {
  const types = commandSchema.options.map(({ shape }) => shape.type.value);
  const accepted = new Set<CommandType>();

  test.each(Array.from({ length: SEEDS }, (_, seed) => seed))(
    "leaves a valid state and no secret in the view, seed %i",
    (seed) => {
      const random = makeRandom(seed);
      const game = new Game();
      const sight = new Sight();
      for (let step = 0; step < STEPS; step++) {
        // Deleting less often lets the table grow.
        let type = random.pick(types, "next_turn");
        if (type.startsWith("delete") && random.chance(0.6)) type = "place_tokens";
        const { state } = game;
        const message = { type, requestId: "r1", ...randomFields(type, state, random) };
        const parsed = parseCommand(message);
        if (!parsed.ok) continue;

        const before = JSON.stringify(state);
        const result = game.try(parsed.command);
        expect(JSON.stringify(state)).toBe(before);
        if (!result.ok) continue;
        accepted.add(type);
        expectConsistent(result.state);
        expectNoSecret(result.state, sight);
        expect(changesSchema.safeParse(result.changes).error).toBeUndefined();
        expect(applyChanges(state, result.changes)).toEqual(result.state);
        // Who reads the state again finds the same last step.
        const last = game.steps.at(-1);
        expect(result.state.lastStep).toEqual(last && summarizeStep(last));
      }
    },
    30_000,
  );

  test("tried every command", () => {
    expect(types.filter((type) => !accepted.has(type))).toEqual([]);
  });
});
