import { z } from "zod";
import { campaignSchema } from "./campaign.ts";
import { idSchema } from "./common.ts";
import { creatureSchema, monsterTemplateSchema } from "./creature.ts";
import { explorationSchema } from "./exploration.ts";
import { sceneSchema } from "./scene.ts";
import { sessionSchema } from "./session.ts";
import { tokenSchema } from "./token.ts";
import { stepSummarySchema } from "./undo-step.ts";

const idsSchema = z.array(idSchema).exactOptional();

/**
 * What one command changes. Each entity is whole: it replaces the one with its id, or is new.
 * What is deleted because of something else is listed too.
 */
export const changesSchema = z.strictObject({
  campaign: campaignSchema.exactOptional(),
  session: sessionSchema.exactOptional(),
  scenes: z.array(sceneSchema).exactOptional(),
  creatures: z.array(creatureSchema).exactOptional(),
  monsterTemplates: z.array(monsterTemplateSchema).exactOptional(),
  tokens: z.array(tokenSchema).exactOptional(),
  explorations: z.array(explorationSchema).exactOptional(),
  /** What `undo` would take back from now on. Null when there is nothing. */
  lastStep: stepSummarySchema.nullable().exactOptional(),
  /** Ids. Those of `explorations` are ids of scenes. */
  deleted: z
    .strictObject({
      scenes: idsSchema,
      creatures: idsSchema,
      monsterTemplates: idsSchema,
      tokens: idsSchema,
      explorations: idsSchema,
    })
    .exactOptional(),
});
export type Changes = z.infer<typeof changesSchema>;
