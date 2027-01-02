import { z } from "zod";
import type { SceneError } from "./errors.ts";

const noParams = z.strictObject({});

/** Why the server refused a message. Codes are stable, and the interface translates them. */
export const protocolErrorSchema = z.discriminatedUnion("code", [
  z.strictObject({
    code: z.literal("unsupported_protocol_version"),
    params: z.strictObject({ supported: z.number(), received: z.number() }),
  }),
  /** The connection does not start with a valid hello, and then with the table to open. */
  z.strictObject({ code: z.literal("hello_expected"), params: noParams }),
  z.strictObject({
    code: z.literal("invalid_message"),
    params: z.strictObject({ errors: z.array(z.custom<SceneError>()), truncated: z.boolean() }),
  }),
  z.strictObject({ code: z.literal("forbidden"), params: noParams }),
  /** Something the command refers to does not exist, or belongs to another campaign. */
  z.strictObject({
    code: z.literal("not_found"),
    params: z.strictObject({
      of: z.enum([
        "scene",
        "token",
        "opening",
        "creature",
        "monster_template",
        "appearance",
        "marker",
        "file",
      ]),
      id: z.string(),
    }),
  }),
  /** The creature already has a token on the scene. */
  z.strictObject({
    code: z.literal("already_placed"),
    params: z.strictObject({ creatureId: z.string() }),
  }),
  /** The command makes no sense in the current state, such as the next turn outside combat. */
  z.strictObject({
    code: z.literal("not_applicable"),
    params: z.strictObject({
      reason: z
        .enum([
          /** This version declares the command but does not run it yet. */
          "not_supported",
          /** What the command replaces is no longer as the sender saw it. */
          "changed_elsewhere",
          "zone_crosses_itself",
          /** An opening would be left without a wall under it. */
          "opening_off_wall",
        ])
        .exactOptional(),
      /** The element of the scene that the reason is about. */
      id: z.string().exactOptional(),
    }),
  }),
  /** The disk of the server is full. Nothing was saved. */
  z.strictObject({ code: z.literal("disk_full"), params: noParams }),
  z.strictObject({ code: z.literal("internal_error"), params: noParams }),
]);
export type ProtocolError = z.infer<typeof protocolErrorSchema>;
export type ProtocolErrorCode = ProtocolError["code"];
