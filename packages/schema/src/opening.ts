import { z } from "zod";
import { idSchema } from "./common.ts";
import { MAX_PLAYERS_KEY_LENGTH } from "./limits.ts";

/** The secret part of the link of a players' screen. */
export const playersKeySchema = z.string().min(1).max(MAX_PLAYERS_KEY_LENGTH);

/**
 * The second message of every client, after the hello: which table it wants. It decides what kind of
 * screen the connection is for, until it closes.
 */
const openingSchema = z.discriminatedUnion("type", [
  /** For the GM who owns the campaign. */
  z.strictObject({ type: z.literal("open_table"), campaignId: idSchema }),
  /** For the players' screen. */
  z.strictObject({ type: z.literal("open_players_screen"), key: playersKeySchema }),
]);
export type TableOpening = z.infer<typeof openingSchema>;

export function parseOpening(input: unknown): TableOpening | undefined {
  return openingSchema.safeParse(input).data;
}

/** From a GM who missed some changes. The answer is a `state`. */
export const stateRequestSchema = z.strictObject({ type: z.literal("get_state") });
export type StateRequest = z.infer<typeof stateRequestSchema>;
