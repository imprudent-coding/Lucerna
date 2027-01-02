import { z } from "zod";
import {
  gmNotesSchema,
  idSchema,
  multiLineSchema,
  nameSchema,
  uniqueList,
  VISIBLE,
} from "./common.ts";
import { MAX_TEXT_LENGTH, MAX_TIPS } from "./limits.ts";

/** Only how distances are shown: they are always stored in squares. */
export const distanceUnitSchema = z.enum(["metres", "feet"]);
export type DistanceUnit = z.infer<typeof distanceUnitSchema>;

const tipFields = {
  text: multiLineSchema.trim().max(MAX_TEXT_LENGTH).regex(VISIBLE, { error: "blank_text" }),
};

const general = z.strictObject({ ...tipFields, scope: z.literal("general") });
const ofCampaign = z.strictObject({ ...tipFields, scope: z.literal("campaign") });
const ofScene = z.strictObject({ ...tipFields, scope: z.literal("scene"), sceneId: idSchema });
const id = { id: idSchema };

/** Shown to the players while the curtain is down. */
export const tipSchema = z.discriminatedUnion("scope", [
  /** For every campaign of the same owner. */
  general.extend(id),
  ofCampaign.extend(id),
  ofScene.extend(id),
]);
export type Tip = z.infer<typeof tipSchema>;

/** A tip that does not have its id yet. */
export const newTipSchema = z.discriminatedUnion("scope", [general, ofCampaign, ofScene]);

/** Its scenes, creatures and monster templates refer to it with their `campaignId`. */
export const campaignSchema = z.strictObject({
  id: idSchema,
  ownerId: idSchema,
  name: nameSchema,
  gmNotes: gmNotesSchema,
  distanceUnit: distanceUnitSchema,
  tips: uniqueList(tipSchema, MAX_TIPS, ({ id }) => id, "id").default([]),
  /** Lets the players see that an enemy is wounded, never its hit points. */
  showWounded: z.boolean().default(false),
});
export type Campaign = z.infer<typeof campaignSchema>;
