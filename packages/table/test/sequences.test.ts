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
import {
  applyChanges,
  applyCommand,
  playersFileIds,
  playersView,
  type CommandContext,
} from "../src/index.ts";
import { IMAGES, makeContext, SECRET, tableState } from "./fixtures.ts";

/** Long random sequences of valid and invalid commands, from the same seeds each time. */
const SEEDS = 20;
const STEPS = 250;

function makeRandom(seed: number) {
  let value = seed;
  const next = () => {
    value = (value + 0x6d2b79f5) | 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
  const chance = (probability: number) => next() < probability;
  const pick = <Item>(items: readonly Item[], missing: Item): Item =>
    items[Math.floor(next() * items.length)] ?? missing;
  return { next, chance, pick };
}
type Random = ReturnType<typeof makeRandom>;

let count = 0;
const secret = () => `${SECRET} ${++count}`;

/** The fields of a random command, which often refer to something that exists. */
function randomFields(type: CommandType, state: TableState, random: Random): object {
  const { next, chance, pick } = random;
  const idOf = (items: readonly { id: string }[]) =>
    chance(0.05) ? "missing" : pick(items.map(({ id }) => id), "missing"); // prettier-ignore
  const number = (min: number, max: number) => min + next() * (max - min);
  const integer = (min: number, max: number) => Math.floor(number(min, max + 1));
  const image = () => (chance(0.05) ? "missing" : pick(Object.keys(IMAGES), ""));
  const point = () => [number(-20, 900), chance(0.02) ? 1e9 : number(-20, 700)];
  const size = () => (chance(0.05) ? 0 : pick([0.5, 1, 2, 4], 1));
  const appearance = () => ({ name: secret(), imageId: image(), ...(chance(0.3) && { size: size() }) }); // prettier-ignore
  // Names of creatures are public when the creature is visible.
  const name = () => (chance(0.05) ? " " : `Creature-${++count}`);
  const written = () => ({ gmNotes: secret(), armorClass: integer(0, 30), speed: 6 });
  const newCreature = () => ({
    name: name(),
    ...written(),
    maxHitPoints: integer(0, 50),
    appearances: Array.from({ length: integer(1, 3) }, appearance),
  });
  const edits = () => ({
    ...(chance(0.5) && { name: name() }),
    ...(chance(0.5) && written()),
    ...(chance(0.5) && { maxHitPoints: integer(1, 50) }),
    ...(chance(0.2) && { defaultAppearanceId: pick(["a1", "a2"], "") }),
  });
  const grid = () => ({ size: number(0, 90), offsetX: number(-9, 9), offsetY: 0 });
  const sceneId = idOf(state.scenes);
  const creature = pick(state.creatures, undefined as never) as
    TableState["creatures"][number] | undefined;
  const creatureId = chance(0.05) ? "missing" : (creature?.id ?? "missing");
  const tokenId = idOf(state.tokens);
  const templateId = idOf(state.monsterTemplates);
  const owner = chance(0.7)
    ? { kind: "creature", id: creatureId }
    : { kind: "monster_template", id: templateId };
  const owned = [...state.creatures, ...state.monsterTemplates].find(({ id }) => id === owner.id);
  const appearanceId = idOf(owned?.appearances ?? []);
  const openings = state.scenes.find(({ id }) => id === sceneId)?.openings ?? [];
  const openingId = idOf(openings);
  const creatureIds = [creatureId];

  const fields: Record<CommandType, () => object> = {
    create_scene: () => ({ name: secret(), imageId: image(), grid: grid() }),
    rename_scene: () => ({ sceneId, name: secret() }),
    delete_scene: () => ({ sceneId }),
    reorder_scenes: () => ({
      sceneIds: state.scenes.map(({ id }) => id).sort(() => next() - 0.5).slice(chance(0.1) ? 1 : 0), // prettier-ignore
    }),
    set_grid: () => ({ sceneId, grid: grid() }),
    set_scene_image: () => ({ sceneId, imageId: image() }),
    create_creature: () => ({ kind: pick(["character", "monster"], ""), ...newCreature() }),
    edit_creature: () => ({ creatureId, changes: edits() }),
    duplicate_creature: () => ({ creatureId }),
    delete_creature: () => ({ creatureId }),
    create_monster_template: newCreature,
    edit_monster_template: () => ({ templateId, changes: edits() }),
    duplicate_monster_template: () => ({ templateId }),
    delete_monster_template: () => ({ templateId }),
    create_monsters_from_template: () => ({ templateId, count: integer(0, 3) }),
    add_appearance: () => ({ owner, appearance: appearance() }),
    edit_appearance: () => ({
      owner,
      appearanceId,
      changes: { name: secret(), ...(chance(0.5) && { size: chance(0.5) ? null : size() }) },
    }),
    remove_appearance: () => ({ owner, appearanceId }),
    place_tokens: () => ({
      sceneId,
      tokens: Array.from({ length: integer(1, 3) }, () => ({
        creatureId: idOf(state.creatures),
        position: point(),
        size: size(),
        hidden: chance(0.5),
      })),
    }),
    move_tokens: () => ({
      moves: state.tokens.filter(() => chance(0.3)).map(({ id }) => ({ tokenId: id, position: point() })), // prettier-ignore
    }),
    set_token_size: () => ({ tokenId, size: size() }),
    remove_token: () => ({ tokenId }),
    set_framing: () => ({
      sceneId: chance(0.8) ? (state.session.sceneId ?? sceneId) : sceneId,
      area: chance(0.2)
        ? null
        : { x: number(-50, 500), y: number(-50, 400), width: number(0, 300), height: 90 },
    }),
    reveal_secret_door: () => ({ sceneId, openingId }),
    show_scene: () => ({ sceneId }),
    move_token: () => ({ tokenId, position: point() }),
    set_token_hidden: () => ({ tokenId, hidden: chance(0.5) }),
    set_door_state: () => ({ sceneId, openingId, state: pick(["open", "closed", "ajar"], "") }),
    set_ambient_light: () => ({ sceneId, ambientLight: pick(["day", "night"], "") }),
    set_vision_mode: () => ({ visionMode: pick(["party", "frozen"], "") }),
    set_curtain: () => ({ curtain: { lowered: chance(0.3), imageId: image() } }),
    set_players_screen_language: () => ({ language: pick(["en", "it"], "") }),
    apply_damage: () => ({ creatureIds, amount: integer(0, 9) }),
    apply_healing: () => ({ creatureIds, amount: integer(0, 9) }),
    add_marker: () => ({ creatureIds, marker: { type: "dead", visibility: "everyone" } }),
    remove_marker: () => ({ creatureIds, marker: { type: "dead" } }),
    set_active_appearance: () => ({ creatureId, appearanceId: idOf(creature?.appearances ?? []) }),
    next_turn: () => ({}),
    reorder_initiative: () => ({ creatureIds }),
  };
  return fields[type]();
}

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
    ...scenes.flatMap(({ effects }) => effects.flatMap((effect) => effect.attachedCreatureId ?? [])),
  ]; // prettier-ignore
  expect(toScenes.filter((id) => !sceneIds.has(id))).toEqual([]);
  expect(toCreatures.filter((id) => !creatureIds.has(id))).toEqual([]);
  expect(state.scene).toBe(scenes.find(({ id }) => id === session.sceneId));
  expect(state.exploration).toBe(explorations.find(({ sceneId }) => sceneId === session.sceneId));
  if (session.sceneId === undefined) expect(session.framing).toBeUndefined();
}

/** Checks the view against what is visible, worked out here without using its code. */
function expectNoSecret(state: TableState): void {
  const view = JSON.parse(JSON.stringify(playersView(state))) as unknown;
  const { data, error } = playersViewSchema.safeParse(view);
  expect(error).toBeUndefined();
  const json = JSON.stringify(view);
  expect(json).not.toContain(SECRET);
  expect(json).not.toContain("secret_door");
  if (!data) return;

  const files = playersFileIds(data);
  if (state.session.curtain.lowered) {
    expect([...files]).toEqual([state.session.curtain.imageId]);
    return;
  }
  const { sceneId } = state.session;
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
  const expected = inView.map(
    (creature) => creature.appearances.find(({ id }) => id === creature.activeAppearanceId)?.imageId,
  ); // prettier-ignore
  if (state.scene) expected.push(state.scene.image.fileId);
  expect([...files].sort()).toEqual([...new Set(expected)].sort());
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
      const context: CommandContext = makeContext();
      let state = tableState();
      for (let step = 0; step < STEPS; step++) {
        // Deleting less often lets the table grow.
        let type = random.pick(types, "next_turn");
        if (type.startsWith("delete") && random.chance(0.6)) type = "place_tokens";
        const message = { type, requestId: "r1", ...randomFields(type, state, random) };
        const parsed = parseCommand(message);
        if (!parsed.ok) continue;

        const before = JSON.stringify(state);
        const result = applyCommand(state, parsed.command, context);
        expect(JSON.stringify(state)).toBe(before);
        if (!result.ok) continue;
        accepted.add(type);
        expectConsistent(result.state);
        expectNoSecret(result.state);
        expect(changesSchema.safeParse(result.changes).error).toBeUndefined();
        expect(applyChanges(state, result.changes)).toEqual(result.state);
        state = result.state;
      }
    },
    30_000,
  );

  test("tried every command that this version supports", () => {
    expect(types.filter((type) => !accepted.has(type))).toEqual([
      "set_vision_mode",
      "apply_damage",
      "apply_healing",
      "add_marker",
      "remove_marker",
      "next_turn",
      "reorder_initiative",
    ]);
  });
});
