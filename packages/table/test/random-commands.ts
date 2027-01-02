import {
  conditionSchema,
  type CommandType,
  type StatusMarker,
  type TableState,
} from "@lucerna/schema";
import { makeStep } from "../src/index.ts";
import { randomEdit } from "./editing-fixtures.ts";
import { IMAGES, SECRET } from "./fixtures.ts";

/** The same numbers from the same seed. */
export function makeRandom(seed: number) {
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
export type Random = ReturnType<typeof makeRandom>;

let count = 0;
const secret = () => `${SECRET} ${++count}`;

const markerRef = (marker: StatusMarker) => {
  if (marker.type === "condition") return { type: marker.type, condition: marker.condition };
  return marker.type === "custom" ? { type: marker.type, id: marker.id } : { type: marker.type };
};

/** The fields of a random command, which often refer to something that exists. */
export function randomFields(type: CommandType, state: TableState, random: Random): object {
  const { next, chance, pick } = random;
  const idOf = (items: readonly { id: string }[]) =>
    chance(0.05) ? "missing" : pick(items.map(({ id }) => id), "missing"); // prettier-ignore
  const number = (min: number, max: number) => min + next() * (max - min);
  const integer = (min: number, max: number) => Math.floor(number(min, max + 1));
  const image = () => (chance(0.05) ? "missing" : pick(Object.keys(IMAGES), ""));
  const point = () => [number(-20, 900), chance(0.02) ? 1e9 : number(-20, 700)];
  const size = () => (chance(0.05) ? 0 : pick([0.5, 1, 2, 4], 1));
  const appearance = () => ({ name: secret(), ...(chance(0.7) && { imageId: image() }), ...(chance(0.3) && { size: size() }) }); // prettier-ignore
  // Names of creatures are public when the creature is visible.
  const name = () => (chance(0.05) ? " " : `Creature-${++count}`);
  const written = () => ({ gmNotes: secret(), armorClass: integer(0, 30), speed: 6, ...(chance(0.5) && { size: size() }) }); // prettier-ignore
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
  const creatureIds = [creatureId, ...state.creatures.map(({ id }) => id).filter((id) => id !== creatureId && chance(0.2))]; // prettier-ignore
  const fighter = () =>
    pick(
      state.session.initiative.map((item) => item.creatureId),
      "missing",
    );
  const cards = owned?.quickCards ?? [];
  const cardId = idOf(cards);
  const uses = () => ({ max: integer(1, 3), recovery: pick(["short_rest", "long_rest"], "") });
  // Tips are public while the curtain is lowered.
  const tip = () => ({
    text: `Tip ${++count}`,
    ...pick<object>([{ scope: "general" }, { scope: "campaign" }, { scope: "scene", sceneId }], {}),
  });
  const marker = () => ({
    visibility: pick(["everyone", "gm_only"], ""),
    ...(chance(0.6) && {
      roundsLeft: integer(1, 3),
      ...(chance(0.5) && { turnOf: creatureId }),
      ...(chance(0.4) && { countsAt: "start" }),
    }),
    ...pick<object>(
      [
        ...conditionSchema.options.map((condition) => ({ type: "condition", condition })),
        { type: "exhaustion", level: integer(1, 6) },
        { type: "down", deathSaves: { successes: integer(0, 3), failures: integer(0, 3) } },
        { type: "stable" },
        { type: "dead" },
        { type: "concentration" },
        { type: "custom", name: `Mark ${++count}`, color: "#00aa00" },
      ],
      {},
    ),
  });
  const tipId = idOf(state.campaign.tips);
  const turn = state.session.turn ?? { round: 1, creatureId };
  // Those that can be placed on the scene.
  const here = new Set(state.tokens.filter((token) => token.sceneId === sceneId).map((token) => token.creatureId)); // prettier-ignore
  const absent = state.creatures.filter(({ id }) => !here.has(id));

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
      changes: { name: secret(), ...(chance(0.5) && { size: chance(0.5) ? null : size() }), ...(chance(0.3) && { imageId: chance(0.5) ? null : image() }) }, // prettier-ignore
    }),
    remove_appearance: () => ({ owner, appearanceId }),
    place_tokens: () => ({
      sceneId,
      tokens: Array.from({ length: integer(1, 3) }, () => ({
        creatureId: idOf(chance(0.9) && absent.length > 0 ? absent : state.creatures),
        position: point(),
        size: size(),
        hidden: chance(0.5),
      })),
    }),
    move_tokens: () => ({
      moves: state.tokens.filter(() => chance(0.3)).map(({ id }) => ({ tokenId: id, position: point() })), // prettier-ignore
    }),
    step_tokens: () => ({
      sceneId,
      tokenIds: state.tokens
        .filter((token) => token.sceneId === sceneId && chance(0.5))
        .map(({ id }) => id),
      columns: integer(-1, 1),
      rows: integer(-1, 1),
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
    set_tokens_hidden: () => ({
      tokenIds: state.tokens.filter(() => chance(0.3)).map(({ id }) => id),
      hidden: chance(0.5),
    }),
    edit_scene: () => {
      const scene = state.scenes.find(({ id }) => id === sceneId);
      const step = scene && makeStep(scene, randomEdit(scene, random, secret));
      return step ? { ...step.edit } : { sceneId, remove: [], put: [] };
    },
    set_door_state: () => ({ sceneId, openingId, state: pick(["open", "closed", "ajar"], "") }),
    set_ambient_light: () => ({ sceneId, ambientLight: pick(["day", "night"], "") }),
    set_vision_mode: () => ({
      visionMode: pick(["everything", "party", "active_only", "active_highlighted", "frozen"], ""),
    }),
    set_curtain: () => ({ curtain: { lowered: chance(0.3), imageId: image() } }),
    set_players_screen_language: () => ({ language: pick(["en", "it"], "") }),
    apply_damage: () => ({ creatureIds, amount: integer(0, 9) }),
    apply_healing: () => ({ creatureIds, amount: integer(0, 9) }),
    add_marker: () => ({ creatureIds, marker: marker() }),
    remove_marker: () => ({
      creatureIds,
      marker: markerRef(pick(creature?.markers ?? [], { type: "dead", visibility: "everyone" })),
    }),
    set_active_appearance: () => ({ creatureId, appearanceId: idOf(creature?.appearances ?? []) }),
    next_turn: () => ({ from: turn }),
    reorder_initiative: () => ({
      creatureIds: state.session.initiative.map((item) => item.creatureId).sort(() => next() - 0.5).slice(chance(0.1) ? 1 : 0), // prettier-ignore
    }),
    add_combatants: () => ({
      combatants: state.creatures
        .filter(() => chance(0.5))
        .map(({ id }) => ({ creatureId: id, result: chance(0.1) ? null : integer(-3, 25) })),
    }),
    remove_combatants: () => ({ creatureIds: [fighter()] }),
    set_initiative: () => ({ results: [{ creatureId: fighter(), result: integer(-3, 25) }] }),
    start_combat: () => ({}),
    previous_turn: () => ({ from: turn }),
    end_combat: () => ({}),
    set_temporary_hit_points: () => ({ creatureIds, amount: integer(0, 9) }),
    set_hit_points: () => ({ creatureId, current: integer(0, creature?.hitPoints.max ?? 1) }),
    set_death_saves: () => {
      const dying = state.creatures.filter(({ markers }) => markers.some((item) => item.type === "down")); // prettier-ignore
      return { creatureId: idOf(dying), successes: integer(0, 3), failures: integer(0, 3) };
    },
    add_quick_card: () => ({
      owner,
      card: { name: secret(), text: secret(), ...(chance(0.7) && { uses: uses() }) },
    }),
    edit_quick_card: () => ({
      owner,
      cardId,
      changes: {
        ...(chance(0.5) && { name: secret() }),
        ...(chance(0.7) && { uses: chance(0.2) ? null : uses() }),
        ...(chance(0.3) && { link: chance(0.5) ? null : `https://example.org/${SECRET}` }),
      },
    }),
    remove_quick_card: () => ({ owner, cardId }),
    reorder_quick_cards: () => ({
      owner,
      cardIds: cards.map(({ id }) => id).sort(() => next() - 0.5),
    }),
    set_quick_card_uses: () => ({
      creatureId,
      cardId: idOf((creature?.quickCards ?? []).filter((card) => card.uses)),
      remaining: integer(0, 3),
    }),
    take_rest: () => ({ creatureIds, rest: pick(["short_rest", "long_rest"], "") }),
    add_tip: () => ({ tip: tip() }),
    edit_tip: () => ({ tipId, tip: tip() }),
    remove_tip: () => ({ tipId }),
    reorder_tips: () => ({
      tipIds: state.campaign.tips.map(({ id }) => id).sort(() => next() - 0.5),
    }),
    prepare_scene: () => ({ sceneId: chance(0.3) ? null : sceneId }),
    paint_fog: () => ({
      sceneId,
      action: pick(["cover", "reveal", "erase"], ""),
      shape: chance(0.5)
        ? { type: "brush", points: Array.from({ length: integer(1, 4) }, point), radius: number(1, 90) } // prettier-ignore
        : { type: "rectangle", area: { x: number(-50, 500), y: number(-50, 400), width: number(0, 300), height: 90 } }, // prettier-ignore
    }),
    clear_fog: () => ({ sceneId }),
    clear_exploration: () => ({ sceneId }),
    undo: () => ({ stepId: chance(0.1) ? 1 : (state.lastStep?.id ?? 1) }),
  };
  return fields[type]();
}
