import { describe, expect, test } from "vitest";
import {
  canOpenTable,
  canSend,
  commandSchema,
  gmServerMessageSchema,
  parseCommand,
  parseHello,
  parseOpening,
  playersServerMessageSchema,
  PROTOCOL_VERSION,
  tableStateSchema,
  type ClientRole,
  type CommandType,
} from "../src/index.ts";
import * as valid from "./entity-fixtures.ts";

const requestId = "r1";

const newCreature = {
  name: "Guard",
  gmNotes: "Sleeps.",
  armorClass: 15,
  speed: 6,
  darkvision: 12,
  size: 2,
  initiativeBonus: -1,
  maxHitPoints: 11,
  appearances: [
    { name: "Awake", imageId: "f1" },
    { name: "Asleep", imageId: "f2", size: 2 },
  ],
};

/** A valid example of every command. */
const commands: Record<CommandType, object> = {
  create_scene: { name: "Mill", imageId: "f3", grid: { size: 70, offsetX: 3, offsetY: -4 } },
  rename_scene: { sceneId: "s1", name: "Old mill" },
  delete_scene: { sceneId: "s1" },
  reorder_scenes: { sceneIds: ["s2", "s1"] },
  set_grid: { sceneId: "s1", grid: { size: 70.5, offsetX: 0, offsetY: 0 } },
  set_scene_image: { sceneId: "s1", imageId: "f3" },
  create_creature: { kind: "character", ...newCreature },
  edit_creature: { creatureId: "k1", changes: { maxHitPoints: 12, defaultAppearanceId: "a2" } },
  duplicate_creature: { creatureId: "k1" },
  delete_creature: { creatureId: "k1" },
  create_monster_template: newCreature,
  edit_monster_template: { templateId: "mt1", changes: { gmNotes: "", darkvision: 0 } },
  duplicate_monster_template: { templateId: "mt1" },
  delete_monster_template: { templateId: "mt1" },
  create_monsters_from_template: { templateId: "mt1", count: 8 },
  add_appearance: {
    owner: { kind: "creature", id: "k1" },
    appearance: { name: "A", imageId: "f1" },
  },
  edit_appearance: {
    owner: { kind: "monster_template", id: "mt1" },
    appearanceId: "a1",
    changes: { size: null },
  },
  remove_appearance: { owner: { kind: "creature", id: "k1" }, appearanceId: "a1" },
  place_tokens: {
    sceneId: "s1",
    tokens: [{ creatureId: "k1", position: [1, 2], size: 1, hidden: true }],
  },
  move_tokens: {
    moves: [
      { tokenId: "tk1", position: [1, 2] },
      { tokenId: "tk2", position: [3, 4] },
    ],
  },
  step_tokens: { sceneId: "s1", tokenIds: ["tk1", "tk2"], columns: -1, rows: 0 },
  set_token_size: { tokenId: "tk1", size: 2 },
  remove_token: { tokenId: "tk1" },
  set_framing: { sceneId: "s1", area: { x: 0, y: 5, width: 100, height: 50 } },
  show_scene: { sceneId: "s1" },
  move_token: { tokenId: "tk1", position: [10, 20.5] },
  set_token_hidden: { tokenId: "tk1", hidden: true },
  set_tokens_hidden: { tokenIds: ["tk1", "tk2"], hidden: true },
  edit_scene: {
    sceneId: "s1",
    remove: [{ id: "Wall n. 1", fingerprint: "abc" }],
    put: [
      {
        kind: "wall",
        index: 0,
        element: {
          id: "Wall n. 1",
          points: [
            [1, 2],
            [3, 4],
          ],
        },
      },
      { kind: "opening", index: 0, element: { id: "o", type: "window", from: [1, 2], to: [2, 3] } },
      {
        kind: "light",
        index: 1,
        element: { id: "l", position: [1, 2], bright: 4, dim: 4, color: "#ffb066" },
      },
      {
        kind: "zone",
        index: 0,
        element: {
          id: "z",
          type: "indoor",
          polygon: [
            [0, 0],
            [9, 0],
            [9, 9],
          ],
        },
      },
    ],
    tolerated: ["z"],
    ambientLight: { before: "day", after: "night" },
  },
  set_door_state: { sceneId: "s1", openingId: "Door n. 1", state: "open" },
  reveal_secret_door: { sceneId: "s1", openingId: "Door n. 1" },
  set_ambient_light: { sceneId: "s1", ambientLight: "night" },
  set_vision_mode: { visionMode: "frozen" },
  set_curtain: { curtain: { lowered: true, imageId: "f4" } },
  set_players_screen_language: { language: "it" },
  apply_damage: { creatureIds: ["k1", "k2"], amount: 8 },
  apply_healing: { creatureIds: ["k1"], amount: 5 },
  add_marker: {
    creatureIds: ["k1", "k2"],
    marker: { type: "condition", condition: "prone", visibility: "gm_only", roundsLeft: 2 },
  },
  remove_marker: { creatureIds: ["k1"], marker: { type: "condition", condition: "prone" } },
  set_active_appearance: { creatureId: "k1", appearanceId: "a2" },
  next_turn: { from: { round: 1, creatureId: "k2" } },
  reorder_initiative: { creatureIds: ["k2", "k1"] },
  add_combatants: {
    combatants: [
      { creatureId: "k1", result: null },
      { creatureId: "k2", result: -2 },
    ],
  },
  remove_combatants: { creatureIds: ["k1", "k2"] },
  set_initiative: { results: [{ creatureId: "k1", result: 17 }] },
  start_combat: {},
  previous_turn: { from: { round: 2, creatureId: "k1" } },
  end_combat: {},
  set_temporary_hit_points: { creatureIds: ["k1", "k2"], amount: 0 },
  set_hit_points: { creatureId: "k1", current: 0 },
  set_death_saves: { creatureId: "k1", successes: 2, failures: 3 },
  add_quick_card: {
    owner: { kind: "creature", id: "k1" },
    card: { name: "Shove", text: "", uses: { max: 2, recovery: "short_rest" } },
  },
  edit_quick_card: {
    owner: { kind: "monster_template", id: "mt1" },
    cardId: "q1",
    changes: { uses: null, link: null },
  },
  remove_quick_card: { owner: { kind: "creature", id: "k1" }, cardId: "q1" },
  reorder_quick_cards: { owner: { kind: "creature", id: "k1" }, cardIds: ["q2", "q1"] },
  set_quick_card_uses: { creatureId: "k1", cardId: "q1", remaining: 0 },
  take_rest: { creatureIds: ["k1", "k2"], rest: "long_rest" },
  add_tip: { tip: { scope: "scene", sceneId: "s1", text: "It is cold." } },
  edit_tip: { tipId: "t1", tip: { scope: "general", text: "Rest." } },
  remove_tip: { tipId: "t1" },
  reorder_tips: { tipIds: ["t2", "t1"] },
  prepare_scene: { sceneId: null },
  paint_fog: {
    sceneId: "s1",
    action: "cover",
    shape: { type: "brush", points: [[1, 2.5]], radius: 20 },
  },
  clear_fog: { sceneId: "s1" },
  clear_exploration: { sceneId: "s1" },
  undo: { stepId: 7 },
};
const entries = Object.entries(commands) as [CommandType, object][];

describe("the handshake", () => {
  test("accepts a hello of this version", () => {
    const hello = { type: "hello", protocolVersion: PROTOCOL_VERSION };
    expect(parseHello(hello)).toEqual({ ok: true, hello });
  });

  test("names both versions when they differ, even if the hello has other fields", () => {
    expect(parseHello({ type: "hello", protocolVersion: 99, future: true })).toEqual({
      ok: false,
      error: { code: "unsupported_protocol_version", params: { supported: 6, received: 99 } },
    });
  });

  test.each([
    [null],
    ["hello"],
    [{}],
    [{ type: "hello" }],
    [{ type: "hello", protocolVersion: "6" }],
    [{ type: "hello", protocolVersion: 6, extra: 1 }],
    [{ type: "next_turn", requestId }],
  ])("refuses %j", (input) => {
    expect(parseHello(input)).toEqual({ ok: false, error: { code: "hello_expected", params: {} } });
  });
});

describe("the opening of a table", () => {
  test.each([
    [{ type: "open_table", campaignId: "c1" }],
    [{ type: "open_players_screen", key: "a key" }],
  ])("accepts %j, and refuses an unknown key", (opening) => {
    expect(parseOpening(opening)).toEqual(opening);
    expect(parseOpening({ ...opening, extra: 1 })).toBeUndefined();
  });

  test.each([
    [null],
    [{ type: "open_table" }],
    [{ type: "open_table", campaignId: "" }],
    [{ type: "open_table", campaignId: "c1", ownerId: "u2" }],
    [{ type: "open_players_screen", campaignId: "c1" }],
    [{ type: "open_players_screen", key: "x".repeat(201) }],
    [{ type: "next_turn", requestId }],
  ])("refuses %j", (input) => {
    expect(parseOpening(input)).toBeUndefined();
  });

  test("only those who run campaigns can open a table", () => {
    const roles: ClientRole[] = ["administrator", "gm", "player", "players_screen"];
    expect(roles.filter(canOpenTable)).toEqual(["administrator", "gm"]);
  });
});

describe("commands", () => {
  test.each(entries)("accepts %s, and refuses an unknown key or no request id", (type, fields) => {
    const command = { type, requestId, ...fields };
    expect(parseCommand(command)).toEqual({ ok: true, command });
    expect(parseCommand({ ...command, extra: 1 })).toMatchObject({
      ok: false,
      requestId,
      error: { code: "invalid_message", params: { errors: [{ code: "unknown_key" }] } },
    });
    const withoutId = parseCommand({ type, ...fields });
    expect(withoutId).toMatchObject({
      ok: false,
      error: { params: { errors: [{ code: "missing_field", path: ["requestId"] }] } },
    });
    expect(withoutId).not.toHaveProperty("requestId");
  });

  test.each<[string, CommandType, object, object]>([
    ["no creatures", "apply_damage", { creatureIds: [] }, { code: "out_of_range" }],
    ["a creature twice", "apply_damage", { creatureIds: ["a", "a"] }, { code: "duplicate_id" }],
    ["no damage", "apply_damage", { amount: 0 }, { code: "out_of_range" }],
    ["negative healing", "apply_healing", { amount: -5 }, { code: "out_of_range" }],
    ["half a hit point", "apply_healing", { amount: 0.5 }, { code: "wrong_type" }],
    ["a position off the scale", "move_token", { position: [1e9, 0] }, { code: "out_of_range" }],
    ["a position that is not one", "move_token", { position: [1] }, { code: "wrong_type" }],
    ["an id for a new scene", "create_scene", { id: "s1" }, { code: "unknown_key" }],
    ["a scene twice", "reorder_scenes", { sceneIds: ["a", "a"] }, { code: "duplicate_id" }],
    ["no appearance", "create_creature", { appearances: [] }, { code: "out_of_range" }],
    ["too many copies", "create_monsters_from_template", { count: 101 }, { code: "out_of_range" }],
    ["hit points in an edit", "edit_creature", { changes: { hitPoints: 1 } }, { code: "unknown_key" }], // prettier-ignore
    ["a token twice", "move_tokens", { moves: [{ tokenId: "a", position: [0, 0] }, { tokenId: "a", position: [1, 1] }] }, { code: "duplicate_id" }], // prettier-ignore
    ["a step of two squares", "step_tokens", { columns: 2 }, { code: "out_of_range" }],
    ["half a step", "step_tokens", { rows: 0.5 }, { code: "wrong_type" }],
    ["a token that may be hidden", "place_tokens", { tokens: [{ creatureId: "k1", position: [0, 0], size: 1 }] }, { code: "missing_field" }], // prettier-ignore
    ["a flat area", "set_framing", { area: { x: 0, y: 0, width: 9, height: 0 } }, { code: "out_of_range" }], // prettier-ignore
    ["an element twice", "edit_scene", { remove: [{ id: "a", fingerprint: "" }, { id: "a", fingerprint: "" }] }, { code: "duplicate_id", path: ["remove", 1, "id"] }], // prettier-ignore
    ["an effect in an edit", "edit_scene", { put: [{ kind: "effect", index: 0, element: { id: "e" } }] }, { code: "invalid_value", path: ["put", 0, "kind"] }], // prettier-ignore
    ["a door ajar", "set_door_state", { state: "ajar" }, { code: "invalid_value" }],
    [
      "a marker without visibility",
      "add_marker",
      { marker: { type: "dead" } },
      { code: "missing_field", path: ["marker", "visibility"] },
    ],
    [
      "an unknown marker to remove",
      "remove_marker",
      { marker: { type: "sleepy" } },
      { code: "invalid_value", path: ["marker", "type"] },
    ],
    ["a count that only the server keeps", "add_marker", { marker: { type: "dead", visibility: "everyone", roundsLeft: 1, addedInTurn: true } }, { code: "unknown_key" }], // prettier-ignore
    ["a marker of no rounds", "add_marker", { marker: { type: "dead", visibility: "everyone", roundsLeft: 0 } }, { code: "out_of_range" }], // prettier-ignore
    ["a next turn from nowhere", "next_turn", { from: undefined }, { code: "missing_field" }],
    ["no combatants", "add_combatants", { combatants: [] }, { code: "out_of_range" }],
    ["a combatant twice", "set_initiative", { results: [{ creatureId: "a", result: 1 }, { creatureId: "a", result: 2 }] }, { code: "duplicate_id" }], // prettier-ignore
    ["four failures", "set_death_saves", { failures: 4 }, { code: "out_of_range" }],
    ["an id for a new card", "add_quick_card", { card: { id: "q1", name: "A" } }, { code: "unknown_key" }], // prettier-ignore
    ["the remaining uses in an edit", "edit_quick_card", { changes: { uses: { max: 2, remaining: 1, recovery: "long_rest" } } }, { code: "unknown_key" }], // prettier-ignore
    ["a tip without its scene", "add_tip", { tip: { scope: "scene", text: "A" } }, { code: "missing_field" }], // prettier-ignore
    ["an empty tip", "edit_tip", { tip: { scope: "general", text: " " } }, { code: "blank_text" }],
    ["a stroke that is too long", "paint_fog", { shape: { type: "brush", radius: 9, points: Array(2_001).fill([1, 1]) } }, { code: "out_of_range" }], // prettier-ignore
    ["a stroke without points", "paint_fog", { shape: { type: "brush", radius: 9, points: [] } }, { code: "out_of_range" }], // prettier-ignore
    ["an undo of no step", "undo", { stepId: 0 }, { code: "out_of_range" }],
  ])("refuses %s", (_, type, change, error) => {
    const result = parseCommand({ type, requestId, ...commands[type], ...change });
    expect(result).toMatchObject({
      ok: false,
      requestId,
      error: { code: "invalid_message", params: { errors: [error], truncated: false } },
    });
  });

  test("the largest lists fit in a message of 256 KiB, which closes the connection beyond it", () => {
    const ids = (count: number) => Array.from({ length: count }, (_, i) => `${i}`.padStart(100, "x")); // prettier-ignore
    const longest = -65_535.123_456_789_01;
    const largest: [CommandType, object][] = [
      ["paint_fog", { shape: { type: "brush", radius: 9, points: Array(2_000).fill([longest, longest]) } }], // prettier-ignore
      ["add_combatants", { combatants: ids(500).map((creatureId) => ({ creatureId, result: -999 })) }], // prettier-ignore
      ["reorder_tips", { tipIds: ids(1_000) }],
      ["reorder_quick_cards", { cardIds: ids(200) }],
      ["take_rest", { creatureIds: ids(500) }],
    ];
    for (const [type, fields] of largest) {
      const command = { type, requestId, ...commands[type], ...fields };
      expect(parseCommand(command).ok, type).toBe(true);
      expect(JSON.stringify(command).length, type).toBeLessThan(256 * 1024);
    }
  });

  test("a custom marker without an id is a new one", () => {
    const marker = { type: "custom", name: "Hexed", color: "#aa00aa", visibility: "everyone" };
    const command = { type: "add_marker", requestId, creatureIds: ["k1"], marker };
    expect(parseCommand(command)).toStrictEqual({ ok: true, command });
  });

  test("an edit of a quick card has no defaults either", () => {
    const owner = { kind: "creature", id: "k1" };
    const edit = { type: "edit_quick_card", requestId, owner, cardId: "q1", changes: {} };
    expect(parseCommand(edit)).toStrictEqual({ ok: true, command: edit });
  });

  test("an edit has only the fields that were sent, without defaults", () => {
    const edit = { type: "edit_creature", requestId, creatureId: "k1", changes: {} };
    expect(parseCommand(edit)).toStrictEqual({ ok: true, command: edit });
  });

  test.each([[null], [[]], ["next_turn"], [{ type: "drop_table", requestId: "../x" }]])(
    "refuses %j without a request id",
    (input) => {
      const result = parseCommand(input);
      expect(result).toMatchObject({ ok: false, error: { code: "invalid_message" } });
      expect(result).not.toHaveProperty("requestId");
    },
  );
});

describe("permissions", () => {
  // Written by hand: a wrong entry in the table must not correct the test.
  test.each<[CommandType, Record<ClientRole, boolean>]>([
    ["create_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["rename_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["delete_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["reorder_scenes", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_grid", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_scene_image", { administrator: true, gm: true, player: false, players_screen: false }],
    ["create_creature", { administrator: true, gm: true, player: false, players_screen: false }],
    ["edit_creature", { administrator: true, gm: true, player: false, players_screen: false }],
    ["duplicate_creature", { administrator: true, gm: true, player: false, players_screen: false }],
    ["delete_creature", { administrator: true, gm: true, player: false, players_screen: false }],
    [
      "create_monster_template",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    [
      "edit_monster_template",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    [
      "duplicate_monster_template",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    [
      "delete_monster_template",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    [
      "create_monsters_from_template",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    ["add_appearance", { administrator: true, gm: true, player: false, players_screen: false }],
    ["edit_appearance", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_appearance", { administrator: true, gm: true, player: false, players_screen: false }],
    ["place_tokens", { administrator: true, gm: true, player: false, players_screen: false }],
    ["move_tokens", { administrator: true, gm: true, player: false, players_screen: false }],
    ["step_tokens", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_token_size", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_token", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_framing", { administrator: true, gm: true, player: false, players_screen: false }],
    ["reveal_secret_door", { administrator: true, gm: true, player: false, players_screen: false }],
    ["show_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["move_token", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_token_hidden", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_tokens_hidden", { administrator: true, gm: true, player: false, players_screen: false }],
    ["edit_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_door_state", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_ambient_light", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_vision_mode", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_curtain", { administrator: true, gm: true, player: false, players_screen: false }],
    [
      "set_players_screen_language",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    ["apply_damage", { administrator: true, gm: true, player: false, players_screen: false }],
    ["apply_healing", { administrator: true, gm: true, player: false, players_screen: false }],
    ["add_marker", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_marker", { administrator: true, gm: true, player: false, players_screen: false }],
    [
      "set_active_appearance",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    ["next_turn", { administrator: true, gm: true, player: false, players_screen: false }],
    ["reorder_initiative", { administrator: true, gm: true, player: false, players_screen: false }],
    ["add_combatants", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_combatants", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_initiative", { administrator: true, gm: true, player: false, players_screen: false }],
    ["start_combat", { administrator: true, gm: true, player: false, players_screen: false }],
    ["previous_turn", { administrator: true, gm: true, player: false, players_screen: false }],
    ["end_combat", { administrator: true, gm: true, player: false, players_screen: false }],
    [
      "set_temporary_hit_points",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    ["set_hit_points", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_death_saves", { administrator: true, gm: true, player: false, players_screen: false }],
    ["add_quick_card", { administrator: true, gm: true, player: false, players_screen: false }],
    ["edit_quick_card", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_quick_card", { administrator: true, gm: true, player: false, players_screen: false }],
    [
      "reorder_quick_cards",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    [
      "set_quick_card_uses",
      { administrator: true, gm: true, player: false, players_screen: false },
    ],
    ["take_rest", { administrator: true, gm: true, player: false, players_screen: false }],
    ["add_tip", { administrator: true, gm: true, player: false, players_screen: false }],
    ["edit_tip", { administrator: true, gm: true, player: false, players_screen: false }],
    ["remove_tip", { administrator: true, gm: true, player: false, players_screen: false }],
    ["reorder_tips", { administrator: true, gm: true, player: false, players_screen: false }],
    ["prepare_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["paint_fog", { administrator: true, gm: true, player: false, players_screen: false }],
    ["clear_fog", { administrator: true, gm: true, player: false, players_screen: false }],
    ["clear_exploration", { administrator: true, gm: true, player: false, players_screen: false }],
    ["undo", { administrator: true, gm: true, player: false, players_screen: false }],
  ])("%s", (command, expected) => {
    for (const [role, allowed] of Object.entries(expected)) {
      expect(canSend(role as ClientRole, command), role).toBe(allowed);
    }
  });

  test("every command of the protocol is in the list above", () => {
    expect(commandSchema.options.map(({ shape }) => shape.type.value)).toEqual(
      entries.map(([type]) => type),
    );
    expect(entries).toHaveLength(66);
  });

  test.each(["unknown", "toString", "__proto__", "hello"])("denies %s to everyone", (command) => {
    expect(canSend("administrator", command as CommandType)).toBe(false);
  });

  test("denies everything to an unknown role", () => {
    for (const [type] of entries) expect(canSend("owner" as ClientRole, type)).toBe(false);
  });
});

describe("server messages", () => {
  const state = {
    campaign: valid.campaign,
    otherGeneralTips: [{ id: "t9", scope: "general", text: "Rest." }],
    session: valid.session,
    scene: valid.scene,
    tokens: [valid.token],
    creatures: [valid.character, valid.monster],
    exploration: valid.exploration,
    scenes: [valid.scene],
    monsterTemplates: [valid.template],
    explorations: [valid.exploration],
  };
  const step = {
    id: 6,
    command: "next_turn",
    creatureIds: ["k1"],
    expired: [{ creatureId: "k2", marker: valid.character.markers[1] }],
  };
  const welcome = { type: "welcome", protocolVersion: 6 };
  const forbidden = { code: "forbidden", params: {} };

  test.each([
    [welcome],
    [{ type: "alive" }],
    [{ type: "state", revision: 4, state: tableStateSchema.parse(state) }],
    [
      {
        type: "changes",
        revision: 5,
        changes: {
          session: valid.session,
          tokens: [valid.token],
          deleted: { creatures: ["k9"], tokens: ["tk9"] },
        },
      },
    ],
    [{ type: "changes", revision: 6, changes: { lastStep: null } }],
    [{ type: "changes", revision: 6, changes: { lastStep: step } }],
    [{ type: "players_screens", screens: [{ ready: ["f1"], failed: [] }] }],
    [{ type: "accepted", requestId, createdIds: ["k9"] }],
    [{ type: "rejected", requestId, error: forbidden }],
    [{ type: "error", error: { code: "hello_expected", params: {} } }],
  ])("a GM can receive %j", (message) => {
    expect(gmServerMessageSchema.safeParse(message).success).toBe(true);
    expect(gmServerMessageSchema.safeParse({ ...message, extra: 1 }).success).toBe(false);
  });

  test("the refusal of a command is a valid message", () => {
    const result = parseCommand({ type: "next_turn", requestId, extra: 1 });
    const message = { type: "rejected", requestId, error: !result.ok && result.error };
    expect(gmServerMessageSchema.safeParse(message).success).toBe(true);
  });

  test.each([
    [{ type: "rejected", requestId, error: "You cannot do that" }],
    [{ type: "rejected", requestId, error: { code: "oops", params: {} } }],
    [{ type: "changes", revision: 5, changes: [] }],
    [{ type: "changes", revision: 5, changes: { tokens: [{ ...valid.token, hidden: "no" }] } }],
    [{ type: "changes", revision: 5, changes: { deleted: { users: ["u1"] } } }],
    [{ type: "changes", changes: {} }],
    [{ type: "changes", revision: 5, changes: { lastStep: { ...step, command: "move_token" } } }],
    [{ type: "changes", revision: 5, changes: { lastStep: { ...step, before: {} } } }],
    [{ type: "accepted", requestId }],
  ])("a GM cannot receive %j", (message) => {
    expect(gmServerMessageSchema.safeParse(message).success).toBe(false);
  });

  test("the players' screen has its own messages", () => {
    const accepts = (message: unknown) => playersServerMessageSchema.safeParse(message).success;
    expect(accepts(welcome)).toBe(true);
    expect(accepts({ type: "alive" })).toBe(true);
    expect(accepts({ type: "error", error: forbidden })).toBe(true);
    expect(accepts({ ...welcome, role: "gm" })).toBe(false);
    expect(accepts({ type: "state", revision: 1, state })).toBe(false);
    expect(accepts({ type: "changes", revision: 1, changes: {} })).toBe(false);
    expect(accepts({ type: "view", view: state })).toBe(false);
    expect(accepts({ type: "players_screens", screens: [] })).toBe(false);
    expect(accepts({ type: "accepted", requestId, createdIds: [] })).toBe(false);
  });
});
