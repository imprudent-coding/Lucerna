import { z } from "zod";
import { idSchema, languageSchema, uniqueList } from "./common.ts";
import { ambientLightSchema, doorSchema, elementIdSchema, pointSchema } from "./geometry.ts";
import { MAX_COMBATANTS, MAX_HIT_POINTS } from "./limits.ts";
import { parseEntity } from "./parse-entity.ts";
import type { ProtocolError } from "./protocol-errors.ts";
import { curtainSchema, visionModeSchema } from "./session.ts";
import { conditionSchema, statusMarkerSchema } from "./status-marker.ts";

/** Chosen by the client, which finds it in the reply. */
const requestIdSchema = idSchema;

const creatureIdsSchema = uniqueList(idSchema, MAX_COMBATANTS, (id) => id);
/** The creatures that a command changes together. */
const targets = { creatureIds: creatureIdsSchema.min(1, { abort: true }) };
const amountSchema = z.int().min(1).max(MAX_HIT_POINTS);

/** Which marker to remove: a creature has at most one that matches. */
const markerRefSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("condition"), condition: conditionSchema }),
  z.strictObject({ type: z.literal("exhaustion") }),
  z.strictObject({ type: z.literal("down") }),
  z.strictObject({ type: z.literal("stable") }),
  z.strictObject({ type: z.literal("dead") }),
  z.strictObject({ type: z.literal("concentration") }),
  z.strictObject({ type: z.literal("custom"), id: idSchema }),
]);

function command<Type extends string, Shape extends z.ZodRawShape>(type: Type, shape: Shape) {
  return z.strictObject({ type: z.literal(type), requestId: requestIdSchema, ...shape });
}

/** What a client asks the server to do. Each one has an entry in `permissions.ts`. */
export const commandSchema = z.discriminatedUnion("type", [
  command("show_scene", { sceneId: idSchema }),
  command("move_token", { tokenId: idSchema, position: pointSchema }),
  command("set_token_hidden", { tokenId: idSchema, hidden: z.boolean() }),
  command("set_door_state", {
    sceneId: idSchema,
    openingId: elementIdSchema,
    state: doorSchema.shape.state,
  }),
  command("set_ambient_light", { sceneId: idSchema, ambientLight: ambientLightSchema }),
  command("set_vision_mode", { visionMode: visionModeSchema }),
  command("set_curtain", { curtain: curtainSchema }),
  command("set_players_screen_language", { language: languageSchema }),
  command("apply_damage", { ...targets, amount: amountSchema }),
  command("apply_healing", { ...targets, amount: amountSchema }),
  /** Replaces the marker of the same kind, if the creature has one. */
  command("add_marker", { ...targets, marker: statusMarkerSchema }),
  command("remove_marker", { ...targets, marker: markerRefSchema }),
  command("set_active_appearance", { creatureId: idSchema, appearanceId: idSchema }),
  command("next_turn", {}),
  /** The whole new order, with the same creatures. */
  command("reorder_initiative", { creatureIds: creatureIdsSchema }),
]);
export type Command = z.infer<typeof commandSchema>;
export type CommandType = Command["type"];

export type CommandResult =
  | { ok: true; command: Command }
  /** `requestId` is absent when the message has no valid one. */
  | { ok: false; requestId?: string; error: ProtocolError };

/** Reads any message after the hello. It never throws on bad input. */
export function parseCommand(input: unknown): CommandResult {
  const result = parseEntity(commandSchema, input);
  if (result.ok) return { ok: true, command: result.entity };
  const { errors, truncated } = result;
  const error: ProtocolError = { code: "invalid_message", params: { errors, truncated } };
  const request = z.looseObject({ requestId: requestIdSchema }).safeParse(input);
  return request.success
    ? { ok: false, requestId: request.data.requestId, error }
    : { ok: false, error };
}
