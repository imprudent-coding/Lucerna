import { z } from "zod";
import { campaignSchema, tipSchema } from "./campaign.ts";
import { creatureSchema, monsterTemplateSchema } from "./creature.ts";
import { explorationSchema } from "./exploration.ts";
import { sceneSchema } from "./scene.ts";
import { sessionSchema } from "./session.ts";
import { tokenSchema } from "./token.ts";
import { stepSummarySchema } from "./undo-step.ts";

/** Everything about a running table. For GM clients only: `toPlayersView` makes the safe copy. */
export const gameStateSchema = z.strictObject({
  campaign: campaignSchema,
  /** The general tips written in the other campaigns of the same owner. */
  otherGeneralTips: z.array(tipSchema),
  session: sessionSchema,
  /** The one in `session.sceneId`. */
  scene: sceneSchema.optional(),
  /** On all the scenes of the campaign: they tell which characters are hidden. */
  tokens: z.array(tokenSchema),
  /** All those of the campaign. */
  creatures: z.array(creatureSchema),
  exploration: explorationSchema.optional(),
});
export type GameState = z.infer<typeof gameStateSchema>;

/**
 * The same, with all that the GM can change in the campaign. `scene` and `exploration` are those of
 * `session.sceneId` in the lists.
 */
export const tableStateSchema = gameStateSchema.extend({
  scenes: z.array(sceneSchema),
  monsterTemplates: z.array(monsterTemplateSchema),
  explorations: z.array(explorationSchema),
  /** Absent when there is nothing to undo. */
  lastStep: stepSummarySchema.exactOptional(),
});
export type TableState = z.infer<typeof tableStateSchema>;
