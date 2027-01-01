import { z } from "zod";
import { idSchema, languageSchema, uniqueList } from "./common.ts";
import { idIssue } from "./errors.ts";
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
  /** Null while the result is awaited. */
  result: z.int().min(-MAX_INITIATIVE).max(MAX_INITIATIVE).nullable(),
});

/** What the players see while it is lowered: an image, with the tips of the campaign. */
export const curtainSchema = z.strictObject({ lowered: z.boolean(), imageId: idSchema.optional() });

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
    curtain: curtainSchema,
    /** That screen has no account to take the language from. */
    playersScreenLanguage: languageSchema,
  })
  .superRefine(({ initiative, turn }, ctx) => {
    if (turn && !initiative.some(({ creatureId }) => creatureId === turn.creatureId)) {
      ctx.addIssue(idIssue("unknown_reference", ["turn", "creatureId"], turn.creatureId));
    }
  });
export type Session = z.infer<typeof sessionSchema>;
