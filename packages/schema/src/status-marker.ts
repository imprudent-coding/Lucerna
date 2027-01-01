import { z } from "zod";
import { colorSchema, idSchema, nameSchema } from "./common.ts";
import { customIssue, idIssue } from "./errors.ts";
import { MAX_DEATH_SAVES, MAX_EXHAUSTION, MAX_MARKERS, MAX_ROUNDS } from "./limits.ts";

/** The conditions of the 2014 rules. Exhaustion is apart, because it has levels. */
export const conditionSchema = z.enum([
  "blinded",
  "charmed",
  "deafened",
  "frightened",
  "grappled",
  "incapacitated",
  "invisible",
  "paralyzed",
  "petrified",
  "poisoned",
  "prone",
  "restrained",
  "stunned",
  "unconscious",
]);
export type Condition = z.infer<typeof conditionSchema>;

export const visibilitySchema = z.enum(["everyone", "gm_only"]);
export type Visibility = z.infer<typeof visibilitySchema>;

const markerFields = {
  visibility: visibilitySchema,
  /** Absent when the marker stays until it is removed. */
  roundsLeft: z.int().min(0).max(MAX_ROUNDS).optional(),
};
const deathSavesSchema = z.int().min(0).max(MAX_DEATH_SAVES);

export const statusMarkerSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...markerFields, type: z.literal("condition"), condition: conditionSchema }),
  z.strictObject({
    ...markerFields,
    type: z.literal("exhaustion"),
    level: z.int().min(1).max(MAX_EXHAUSTION),
  }),
  z.strictObject({
    ...markerFields,
    type: z.literal("down"),
    deathSaves: z.strictObject({ successes: deathSavesSchema, failures: deathSavesSchema }),
  }),
  z.strictObject({ ...markerFields, type: z.literal("stable") }),
  z.strictObject({ ...markerFields, type: z.literal("dead") }),
  z.strictObject({ ...markerFields, type: z.literal("concentration") }),
  z.strictObject({
    ...markerFields,
    type: z.literal("custom"),
    id: idSchema,
    name: nameSchema,
    color: colorSchema,
  }),
]);
export type StatusMarker = z.infer<typeof statusMarkerSchema>;

/** What a creature can have only once, apart from custom markers. */
function slotOf(marker: Exclude<StatusMarker, { type: "custom" }>): string {
  switch (marker.type) {
    case "condition":
      return marker.condition;
    case "down":
    case "stable":
    case "dead":
      return "vital_state";
    default:
      return marker.type;
  }
}

export const statusMarkersSchema = z
  .array(statusMarkerSchema)
  .max(MAX_MARKERS, { abort: true })
  .superRefine((markers, ctx) => {
    const slots = new Set<string>();
    const customIds = new Set<string>();
    for (const [index, marker] of markers.entries()) {
      if (marker.type === "custom") {
        const { id } = marker;
        if (customIds.has(id)) ctx.addIssue(idIssue("duplicate_id", [index, "id"], id));
        customIds.add(id);
      } else {
        const slot = slotOf(marker);
        if (slots.has(slot)) ctx.addIssue(customIssue("duplicate_marker", [index], { slot }));
        slots.add(slot);
      }
    }
  });

function hasCondition(markers: readonly StatusMarker[], conditions: readonly Condition[]): boolean {
  return markers.some(
    (marker) => marker.type === "condition" && conditions.includes(marker.condition),
  );
}

export function isIncapacitated(markers: readonly StatusMarker[]): boolean {
  return hasCondition(markers, [
    "incapacitated",
    "paralyzed",
    "petrified",
    "stunned",
    "unconscious",
  ]);
}

/** Tells whether what the creature sees is part of the view on the players' screen. */
export function contributesToPartyView(markers: readonly StatusMarker[]): boolean {
  return (
    !hasCondition(markers, ["blinded", "unconscious"]) &&
    !markers.some(({ type }) => type === "dead")
  );
}
