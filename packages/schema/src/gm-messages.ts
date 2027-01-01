import { z } from "zod";
import { idSchema } from "./common.ts";
import { creatureSchema } from "./creature.ts";
import { gameStateSchema } from "./game-state.ts";
import { PROTOCOL_VERSION } from "./handshake.ts";
import { protocolErrorSchema } from "./protocol-errors.ts";
import { sceneSchema } from "./scene.ts";
import { sessionSchema } from "./session.ts";
import { tokenSchema } from "./token.ts";
import { roleSchema } from "./user.ts";

/** An entity that replaces the one with the same id. */
const changeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("session"), session: sessionSchema }),
  z.strictObject({ type: z.literal("scene"), scene: sceneSchema }),
  z.strictObject({ type: z.literal("token"), token: tokenSchema }),
  z.strictObject({ type: z.literal("creature"), creature: creatureSchema }),
]);

/** What the server sends to a GM. The players' screen has its own type, in `players-view.ts`. */
export const gmServerMessageSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("welcome"),
    protocolVersion: z.literal(PROTOCOL_VERSION),
    role: roleSchema,
  }),
  /** After the welcome, and whenever another scene is shown. */
  z.strictObject({ type: z.literal("state"), state: gameStateSchema }),
  /** All that one command changed, to apply together. */
  z.strictObject({ type: z.literal("changes"), changes: z.array(changeSchema).min(1) }),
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
