import { z } from "zod";
import { distanceSchema, gmNotesSchema, idSchema, nameSchema, uniqueList } from "./common.ts";
import { customIssue, idIssue } from "./errors.ts";
import {
  MAX_APPEARANCES,
  MAX_ARMOR_CLASS,
  MAX_HIT_POINTS,
  MAX_INITIATIVE,
  MAX_QUICK_CARDS,
} from "./limits.ts";
import { quickCardSchema } from "./quick-card.ts";
import { statusMarkersSchema } from "./status-marker.ts";
import { tokenSizeSchema } from "./token.ts";

export const appearanceSchema = z.strictObject({
  id: idSchema,
  name: nameSchema,
  /** Without one, the initials of the creature are shown. */
  imageId: idSchema.optional(),
  /** While the appearance is active, it replaces the size of the token. */
  size: tokenSizeSchema.optional(),
});
export type Appearance = z.infer<typeof appearanceSchema>;

const maxHitPointsSchema = z.int().min(1).max(MAX_HIT_POINTS);

export const hitPointsSchema = z
  .strictObject({
    current: z.int().min(0).max(MAX_HIT_POINTS),
    max: maxHitPointsSchema,
    temporary: z.int().min(0).max(MAX_HIT_POINTS).default(0),
  })
  .superRefine(({ current, max }, ctx) => {
    if (current > max) {
      ctx.addIssue(customIssue("out_of_range", ["current"], { of: "value", max }));
    }
  });
export type HitPoints = z.infer<typeof hitPointsSchema>;

/** What the GM writes in a creature or in a template. */
const writtenFields = {
  name: nameSchema,
  gmNotes: gmNotesSchema,
  armorClass: z.int().min(0).max(MAX_ARMOR_CLASS),
  speed: distanceSchema,
  /** Range of darkvision: 0 without it. */
  darkvision: distanceSchema.default(0),
  /** For its tokens, in squares. */
  size: tokenSizeSchema.default(1),
  initiativeBonus: z.int().min(-MAX_INITIATIVE).max(MAX_INITIATIVE).default(0),
};

/** What a monster copies from its template. */
const sharedFields = {
  id: idSchema,
  campaignId: idSchema,
  ...writtenFields,
  quickCards: uniqueList(quickCardSchema, MAX_QUICK_CARDS, ({ id }) => id, "id").default([]),
  appearances: uniqueList(appearanceSchema, MAX_APPEARANCES, ({ id }) => id, "id").min(1, {
    abort: true,
  }),
  defaultAppearanceId: idSchema,
};

const creatureFields = {
  ...sharedFields,
  hitPoints: hitPointsSchema,
  markers: statusMarkersSchema.default([]),
  activeAppearanceId: idSchema,
};

function checkAppearance<Key extends "defaultAppearanceId" | "activeAppearanceId">(
  key: Key,
  entity: { appearances: Appearance[] } & Record<Key, string>,
  ctx: z.RefinementCtx,
): void {
  const id = entity[key];
  if (!entity.appearances.some((appearance) => appearance.id === id)) {
    ctx.addIssue(idIssue("unknown_reference", [key], id));
  }
}

/** A single character or monster. What happens to it is stored here, not on its tokens. */
export const creatureSchema = z
  .discriminatedUnion("kind", [
    z.strictObject({ ...creatureFields, kind: z.literal("character") }),
    z.strictObject({
      ...creatureFields,
      kind: z.literal("monster"),
      templateId: idSchema.optional(),
    }),
  ])
  .superRefine((creature, ctx) => {
    checkAppearance("defaultAppearanceId", creature, ctx);
    checkAppearance("activeAppearanceId", creature, ctx);
    // A dead creature can have hit points left, for example after six levels of exhaustion.
    const dying = creature.markers.some(({ type }) => type === "down" || type === "stable");
    if (dying && creature.hitPoints.current > 0) {
      ctx.addIssue(customIssue("out_of_range", ["hitPoints", "current"], { of: "value", max: 0 }));
    }
  });
export type Creature = z.infer<typeof creatureSchema>;

export const monsterTemplateSchema = z
  .strictObject({ ...sharedFields, maxHitPoints: maxHitPointsSchema })
  .superRefine((template, ctx) => {
    checkAppearance("defaultAppearanceId", template, ctx);
  });
export type MonsterTemplate = z.infer<typeof monsterTemplateSchema>;

/** An appearance that does not have its id yet. */
export const newAppearanceSchema = appearanceSchema.omit({ id: true });

/** What a command gives to create a creature or a template. The first appearance is the default. */
export const newCreatureFields = {
  ...writtenFields,
  maxHitPoints: maxHitPointsSchema,
  appearances: z
    .array(newAppearanceSchema)
    .min(1, { abort: true })
    .max(MAX_APPEARANCES, { abort: true }),
};

/** What a command changes in a creature or in a template. What is absent stays as it is. */
export const creatureChangesSchema = z.strictObject({
  name: nameSchema.exactOptional(),
  // Without removing the defaults, an absent field would be set to its default.
  gmNotes: gmNotesSchema.removeDefault().exactOptional(),
  armorClass: writtenFields.armorClass.exactOptional(),
  speed: writtenFields.speed.exactOptional(),
  darkvision: writtenFields.darkvision.removeDefault().exactOptional(),
  size: tokenSizeSchema.exactOptional(),
  initiativeBonus: writtenFields.initiativeBonus.removeDefault().exactOptional(),
  maxHitPoints: maxHitPointsSchema.exactOptional(),
  defaultAppearanceId: idSchema.exactOptional(),
});
