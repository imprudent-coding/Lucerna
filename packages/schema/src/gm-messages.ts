import { z } from "zod";
import { changesSchema } from "./changes.ts";
import { idSchema } from "./common.ts";
import { tableStateSchema } from "./game-state.ts";
import { PROTOCOL_VERSION } from "./handshake.ts";
import { protocolErrorSchema } from "./protocol-errors.ts";
import { roleSchema } from "./user.ts";

/** What the server sends to a GM. The players' screen has its own type, in `players-view.ts`. */
export const gmServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("welcome"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
    role: roleSchema,
  }),
  /** After the welcome, and when the client may have missed some changes. */
  z.strictObject({ type: z.literal("state"), state: tableStateSchema }),
  /** All that one command changed, to apply together. */
  z.strictObject({ type: z.literal("changes"), changes: changesSchema }),
  z.strictObject({ type: z.literal("accepted"), requestId: idSchema }),
  z.strictObject({
    type: z.literal("rejected"),
    requestId: idSchema,
    error: protocolErrorSchema,
  }),
  /** About a message without a valid request id, such as a wrong hello. */
  z.strictObject({ type: z.literal("error"), error: protocolErrorSchema }),
]);
export type GmServerMessage = z.infer<typeof gmServerMessageSchema>;
