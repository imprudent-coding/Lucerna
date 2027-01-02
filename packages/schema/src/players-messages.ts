import { z } from "zod";
import { idSchema } from "./common.ts";
import { PLAYERS_MESSAGES } from "./limits.ts";

/**
 * All that the players' screen can send after its opening: what became of a file that its view names. The
 * server ignores any other file, and forgets what was said when the connection ends.
 */
const playersMessageSchema = z.discriminatedUnion("type", [
  /** Loaded and decoded: it can be shown at once. */
  z.strictObject({ type: z.literal("image_ready"), fileId: idSchema }),
  /** The screen does not try again by itself. */
  z.strictObject({ type: z.literal("image_failed"), fileId: idSchema }),
]);
export type PlayersMessage = z.infer<typeof playersMessageSchema>;

/** Reads the text of a message, or gives nothing if it is anything else. The length comes first. */
export function parsePlayersMessage(text: string): PlayersMessage | undefined {
  if (text.length > PLAYERS_MESSAGES.maxLength) return undefined;
  try {
    return playersMessageSchema.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
}
