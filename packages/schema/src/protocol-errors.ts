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
    /** `not_supported` is for the commands that this version declares but does not run yet. */
    params: z.strictObject({ reason: z.literal("not_supported").exactOptional() }),
  }),
  z.strictObject({ code: z.literal("internal_error"), params: noParams }),
]);
export type ProtocolError = z.infer<typeof protocolErrorSchema>;
export type ProtocolErrorCode = ProtocolError["code"];
