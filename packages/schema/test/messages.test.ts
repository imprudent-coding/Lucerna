import { describe, expect, test } from "vitest";
import {
  canSend,
  commandSchema,
  gameStateSchema,
  gmServerMessageSchema,
  parseCommand,
  parseHello,
  playersServerMessageSchema,
  PROTOCOL_VERSION,
  type ClientRole,
  type CommandType,
} from "../src/index.ts";
import * as valid from "./entity-fixtures.ts";

const requestId = "r1";

/** A valid example of every command. */
const commands: Record<CommandType, object> = {
  show_scene: { sceneId: "s1" },
  move_token: { tokenId: "tk1", position: [10, 20.5] },
  set_token_hidden: { tokenId: "tk1", hidden: true },
  set_door_state: { sceneId: "s1", openingId: "Door n. 1", state: "open" },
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
  next_turn: {},
  reorder_initiative: { creatureIds: ["k2", "k1"] },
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
      error: { code: "unsupported_protocol_version", params: { supported: 1, received: 99 } },
    });
  });

  test.each([
    [null],
    ["hello"],
    [{}],
    [{ type: "hello" }],
    [{ type: "hello", protocolVersion: "1" }],
    [{ type: "hello", protocolVersion: 1, extra: 1 }],
    [{ type: "next_turn", requestId }],
  ])("refuses %j", (input) => {
    expect(parseHello(input)).toEqual({ ok: false, error: { code: "hello_expected", params: {} } });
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
  ])("refuses %s", (_, type, change, error) => {
    const result = parseCommand({ type, requestId, ...commands[type], ...change });
    expect(result).toMatchObject({
      ok: false,
      requestId,
      error: { code: "invalid_message", params: { errors: [error], truncated: false } },
    });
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
    ["show_scene", { administrator: true, gm: true, player: false, players_screen: false }],
    ["move_token", { administrator: true, gm: true, player: false, players_screen: false }],
    ["set_token_hidden", { administrator: true, gm: true, player: false, players_screen: false }],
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
  ])("%s", (command, expected) => {
    for (const [role, allowed] of Object.entries(expected)) {
      expect(canSend(role as ClientRole, command), role).toBe(allowed);
    }
  });

  test("every command of the protocol is in the list above", () => {
    expect(commandSchema.options.map(({ shape }) => shape.type.value)).toEqual(
      entries.map(([type]) => type),
    );
    expect(entries).toHaveLength(15);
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
  };
  const welcome = { type: "welcome", protocolVersion: 1 };
  const forbidden = { code: "forbidden", params: {} };

  test.each([
    [{ ...welcome, role: "gm" }],
    [{ type: "state", state: gameStateSchema.parse(state) }],
    [
      {
        type: "changes",
        changes: [
          { type: "session", session: valid.session },
          { type: "token", token: valid.token },
        ],
      },
    ],
    [{ type: "accepted", requestId }],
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
    [{ type: "changes", changes: [] }],
    [{ type: "changes", changes: [{ type: "token", token: { ...valid.token, hidden: "no" } }] }],
  ])("a GM cannot receive %j", (message) => {
    expect(gmServerMessageSchema.safeParse(message).success).toBe(false);
  });

  test("the players' screen has its own messages", () => {
    const accepts = (message: unknown) => playersServerMessageSchema.safeParse(message).success;
    expect(accepts(welcome)).toBe(true);
    expect(accepts({ type: "error", error: forbidden })).toBe(true);
    expect(accepts({ ...welcome, role: "gm" })).toBe(false);
    expect(accepts({ type: "state", state })).toBe(false);
    expect(accepts({ type: "view", view: state })).toBe(false);
    expect(accepts({ type: "accepted", requestId })).toBe(false);
  });
});
