import { z } from "zod";
import { changesSchema } from "./changes.ts";
import { idSchema } from "./common.ts";
import { tableStateSchema } from "./game-state.ts";
import { PROTOCOL_VERSION } from "./handshake.ts";
import { protocolErrorSchema } from "./protocol-errors.ts";

/** Grows by one with each saved change of the campaign. */
const revisionSchema = z.int().nonnegative();

/** What the server sends to a GM. The players' screen has its own type, in `players-view.ts`. */
export const gmServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("welcome"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
  }),
  z.strictObject({ type: z.literal("alive") }),
  /** After the opening, when the client asks for it, and when the campaign changed in another way. */
  z.strictObject({
    type: z.literal("state"),
    revision: revisionSchema,
    state: tableStateSchema,
  }),
  /**
   * All that one command changed, to apply together. `revision` is the one after it: if it is not the
   * next one, the client missed something and asks for the state.
   */
  z.strictObject({
    type: z.literal("changes"),
    revision: revisionSchema,
    changes: changesSchema,
  }),
  /** To the sender of the command only, after its `changes`. */
  z.strictObject({
    type: z.literal("accepted"),
    requestId: idSchema,
    /** Of the new entities, in the order of the command. */
    createdIds: z.array(idSchema),
  }),
  z.strictObject({
    type: z.literal("rejected"),
    requestId: idSchema,
    error: protocolErrorSchema,
  }),
  /**
   * After the opening and at each change: the files that each open players' screen has loaded, or given up,
   * among those that it can have now. The screens have no name, and nothing of this is stored.
   */
  z.strictObject({
    type: z.literal("players_screens"),
    screens: z.array(z.strictObject({ ready: z.array(idSchema), failed: z.array(idSchema) })),
  }),
  /** About a message without a valid request id, such as a wrong hello. */
  z.strictObject({ type: z.literal("error"), error: protocolErrorSchema }),
]);
export type GmServerMessage = z.infer<typeof gmServerMessageSchema>;
