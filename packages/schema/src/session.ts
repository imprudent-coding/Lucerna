import { z } from "zod";
import { idSchema, languageSchema, uniqueList } from "./common.ts";
import { customIssue } from "./errors.ts";
import { MAX_COMBATANTS, MAX_INITIATIVE, MAX_ROUNDS } from "./limits.ts";

export const visionModeSchema = z.enum([
  "everything",
  "party",
  "active_only",
  "active_highlighted",
  "frozen",
]);
export type VisionMode = z.infer<typeof visionModeSchema>;

const combatantSchema = z.strictObject({
  creatureId: idSchema,
  result: z.int().min(-MAX_INITIATIVE).max(MAX_INITIATIVE),
});

/** The state of the table, for both screens. */
export const sessionSchema = z
  .strictObject({
    id: idSchema,
    campaignId: idSchema,
    /** The scene on the players' screen. Absent before the first one is shown. */
    sceneId: idSchema.optional(),
    visionMode: visionModeSchema.default("active_highlighted"),
    /** In turn order, which the GM can change whatever the results are. */
    initiative: uniqueList(
      combatantSchema,
      MAX_COMBATANTS,
      ({ creatureId }) => creatureId,
      "creatureId",
    ).default([]),
    /** Absent when combat has not started. */
    turn: z
      .strictObject({ round: z.int().min(1).max(MAX_ROUNDS), creatureId: idSchema })
      .optional(),
    curtain: z.strictObject({ lowered: z.boolean(), imageId: idSchema.optional() }),
    /** That screen has no account to take the language from. */
    playersScreenLanguage: languageSchema,
  })
  .superRefine(({ initiative, turn }, ctx) => {
    if (turn && !initiative.some(({ creatureId }) => creatureId === turn.creatureId)) {
      ctx.addIssue(
        customIssue("unknown_reference", ["turn", "creatureId"], { id: turn.creatureId }),
      );
    }
  });
export type Session = z.infer<typeof sessionSchema>;
