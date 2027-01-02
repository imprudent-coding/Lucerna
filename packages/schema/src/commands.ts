import { z } from "zod";
import { idSchema, languageSchema, nameSchema, uniqueList } from "./common.ts";
import { creatureChangesSchema, newAppearanceSchema, newCreatureFields } from "./creature.ts";
import {
  ambientLightSchema,
  doorSchema,
  elementIdSchema,
  lightSchema,
  openingSchema,
  pointSchema,
  wallSchema,
  zoneSchema,
} from "./geometry.ts";
import { gridSchema } from "./grid.ts";
import {
  MAX_COMBATANTS,
  MAX_COPIES,
  MAX_EDITED_ELEMENTS,
  MAX_HIT_POINTS,
  MAX_SCENES,
} from "./limits.ts";
import { parseEntity } from "./parse-entity.ts";
import type { ProtocolError } from "./protocol-errors.ts";
import { areaSchema, curtainSchema, visionModeSchema } from "./session.ts";
import { conditionSchema, statusMarkerSchema } from "./status-marker.ts";
import { tokenSizeSchema } from "./token.ts";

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

/** Who has the appearance. */
const appearanceOwnerSchema = z.strictObject({
  kind: z.enum(["creature", "monster_template"]),
  id: idSchema,
});
export type AppearanceOwner = z.infer<typeof appearanceOwnerSchema>;

const tokenMovesSchema = uniqueList(
  z.strictObject({ tokenId: idSchema, position: pointSchema }),
  MAX_COMBATANTS,
  ({ tokenId }) => tokenId,
  "tokenId",
).min(1, { abort: true });

/** An element as it will be, and its place in the list of its kind. */
const putElement = <Kind extends string, Element extends z.ZodType>(kind: Kind, element: Element) =>
  z.strictObject({ kind: z.literal(kind), index: z.int().min(0), element });

const sceneEditFields = {
  /**
   * The elements that the edit takes away or replaces, with the fingerprint of how the sender saw them.
   * If one is different now, the whole edit is refused.
   */
  remove: uniqueList(
    z.strictObject({ id: elementIdSchema, fingerprint: z.string().max(20) }),
    MAX_EDITED_ELEMENTS,
    ({ id }) => id,
    "id",
  ),
  /** What is not in `remove` is new. What is there keeps the place it has. */
  put: uniqueList(
    z.discriminatedUnion("kind", [
      putElement("wall", wallSchema),
      putElement("opening", openingSchema),
      putElement("light", lightSchema),
      putElement("zone", zoneSchema),
    ]),
    MAX_EDITED_ELEMENTS,
    ({ element }) => element.id,
    "element",
    "id",
  ),
  /**
   * For an undo: openings off the walls and zones that cross themselves, which were so before. Without
   * their id here they are refused.
   */
  tolerated: uniqueList(elementIdSchema, MAX_EDITED_ELEMENTS, (id) => id).exactOptional(),
  ambientLight: z
    .strictObject({ before: ambientLightSchema, after: ambientLightSchema })
    .exactOptional(),
};

function command<Type extends string, Shape extends z.ZodRawShape>(type: Type, shape: Shape) {
  return z.strictObject({ type: z.literal(type), requestId: requestIdSchema, ...shape });
}

/** What a client asks the server to do. Each one has an entry in `permissions.ts`. */
export const commandSchema = z.discriminatedUnion("type", [
  // Ids of new entities are not in the commands: the server chooses them.
  command("create_scene", { name: nameSchema, imageId: idSchema, grid: gridSchema }),
  command("rename_scene", { sceneId: idSchema, name: nameSchema }),
  command("delete_scene", { sceneId: idSchema }),
  /** The whole new order, with the same scenes. */
  command("reorder_scenes", { sceneIds: uniqueList(idSchema, MAX_SCENES, (id) => id) }),
  /** Moves nothing: what is on the map is anchored to the image. */
  command("set_grid", { sceneId: idSchema, grid: gridSchema }),
  /** If the new image has another size, what is on the map is scaled with it. */
  command("set_scene_image", { sceneId: idSchema, imageId: idSchema }),
  command("create_creature", { kind: z.enum(["character", "monster"]), ...newCreatureFields }),
  command("edit_creature", { creatureId: idSchema, changes: creatureChangesSchema }),
  /** The copy has all its hit points and no markers. */
  command("duplicate_creature", { creatureId: idSchema }),
  command("delete_creature", { creatureId: idSchema }),
  command("create_monster_template", newCreatureFields),
  command("edit_monster_template", { templateId: idSchema, changes: creatureChangesSchema }),
  command("duplicate_monster_template", { templateId: idSchema }),
  /** Its monsters stay. */
  command("delete_monster_template", { templateId: idSchema }),
  /** With numbered names, such as "Guard 1" and "Guard 2". */
  command("create_monsters_from_template", {
    templateId: idSchema,
    count: z.int().min(1).max(MAX_COPIES),
  }),
  command("add_appearance", { owner: appearanceOwnerSchema, appearance: newAppearanceSchema }),
  command("edit_appearance", {
    owner: appearanceOwnerSchema,
    appearanceId: idSchema,
    changes: z.strictObject({
      name: nameSchema.exactOptional(),
      /** Null for the initials. */
      imageId: idSchema.nullable().exactOptional(),
      /** Null for the size of the token. */
      size: tokenSizeSchema.nullable().exactOptional(),
    }),
  }),
  command("remove_appearance", { owner: appearanceOwnerSchema, appearanceId: idSchema }),
  /** A creature that is already on the scene is refused, with all the others. */
  command("place_tokens", {
    sceneId: idSchema,
    tokens: z
      .array(
        z.strictObject({
          creatureId: idSchema,
          position: pointSchema,
          size: tokenSizeSchema,
          hidden: z.boolean(),
        }),
      )
      .min(1, { abort: true })
      .max(MAX_COMBATANTS, { abort: true }),
  }),
  command("move_tokens", { moves: tokenMovesSchema }),
  /**
   * By at most one square in each direction, from where they are when the command arrives: two windows can
   * move the same token together. A group stops all together at the border.
   */
  command("step_tokens", {
    sceneId: idSchema,
    tokenIds: uniqueList(idSchema, MAX_COMBATANTS, (id) => id).min(1, { abort: true }),
    columns: z.int().min(-1).max(1),
    rows: z.int().min(-1).max(1),
  }),
  command("set_token_size", { tokenId: idSchema, size: tokenSizeSchema }),
  command("remove_token", { tokenId: idSchema }),
  /** The scene is the one that the GM sees on the players' screen. Null for the whole map. */
  command("set_framing", { sceneId: idSchema, area: areaSchema.nullable() }),
  command("show_scene", { sceneId: idSchema }),
  command("move_token", { tokenId: idSchema, position: pointSchema }),
  command("set_token_hidden", { tokenId: idSchema, hidden: z.boolean() }),
  /** Together, so that the players see one change. */
  command("set_tokens_hidden", {
    tokenIds: uniqueList(idSchema, MAX_COMBATANTS, (id) => id).min(1, { abort: true }),
    hidden: z.boolean(),
  }),
  /** One action of the editor: all of it is done, or nothing. */
  command("edit_scene", { sceneId: idSchema, ...sceneEditFields }),
  /** For doors only. */
  command("set_door_state", {
    sceneId: idSchema,
    openingId: elementIdSchema,
    state: doorSchema.shape.state,
  }),
  /** Turns it into an ordinary door, closed. */
  command("reveal_secret_door", { sceneId: idSchema, openingId: elementIdSchema }),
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
