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

/** When a turn counts for the duration of a marker. Absent for its end. */
const countsAtSchema = z.literal("start").optional();

const markerFields = {
  visibility: visibilitySchema,
  /**
   * Absent when the marker stays until it is removed. One less at the end of each turn of `turnOf`, or at its
   * start: at 0 the marker goes away. It is left at 0 only by the deletion of a creature, until the next turn.
   */
  roundsLeft: z.int().min(0).max(MAX_ROUNDS).optional(),
  /** The creature whose turns count. Absent for the one that has the marker. It can have been deleted. */
  turnOf: idSchema.optional(),
  countsAt: countsAtSchema,
  /**
   * Added during a turn of that creature, or its turn of this round has already counted: the next one does
   * not count.
   */
  addedInTurn: z.literal(true).optional(),
  /** Of an unconscious creature: because it fell to 0 hit points, so healing takes it away. */
  fromFall: z.literal(true).optional(),
};
/** What the GM chooses. */
const newMarkerFields = {
  visibility: visibilitySchema,
  roundsLeft: z.int().min(1).max(MAX_ROUNDS).optional(),
  turnOf: idSchema.optional(),
  countsAt: countsAtSchema,
};
const deathSavesSchema = z.int().min(0).max(MAX_DEATH_SAVES);

/** Successes and failures of the saving throws of a creature that is down. */
export const deathSavesFields = { successes: deathSavesSchema, failures: deathSavesSchema };

const markerSchema = <Fields extends z.ZodRawShape, Id extends z.ZodType>(fields: Fields, id: Id) =>
  z.discriminatedUnion("type", [
    z.strictObject({ ...fields, type: z.literal("condition"), condition: conditionSchema }),
    z.strictObject({
      ...fields,
      type: z.literal("exhaustion"),
      level: z.int().min(1).max(MAX_EXHAUSTION),
    }),
    z.strictObject({
      ...fields,
      type: z.literal("down"),
      deathSaves: z.strictObject(deathSavesFields),
    }),
    z.strictObject({ ...fields, type: z.literal("stable") }),
    z.strictObject({ ...fields, type: z.literal("dead") }),
    z.strictObject({ ...fields, type: z.literal("concentration") }),
    z.strictObject({
      ...fields,
      type: z.literal("custom"),
      id,
      name: nameSchema,
      color: colorSchema,
    }),
  ]);

export const statusMarkerSchema = markerSchema(markerFields, idSchema);
/** A marker as a command gives it. A custom one without an id is new. */
export const newMarkerSchema = markerSchema(newMarkerFields, idSchema.exactOptional());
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

/** The conditions, exhaustion, concentration and a vital state. */
export const RULE_MARKERS = conditionSchema.options.length + 3;

export const statusMarkersSchema = z
  .array(statusMarkerSchema)
  .max(MAX_MARKERS + RULE_MARKERS, { abort: true })
  .superRefine((markers, ctx) => {
    if (markers.filter(({ type }) => type === "custom").length > MAX_MARKERS) {
      ctx.addIssue(customIssue("out_of_range", [], { of: "count", max: MAX_MARKERS }));
    }
    const slots = new Set<string>();
    const customIds = new Set<string>();
    for (const [index, marker] of markers.entries()) {
      // Whose turns count means nothing without how many.
      if (
        marker.roundsLeft === undefined &&
        (marker.turnOf ?? marker.addedInTurn ?? marker.countsAt) !== undefined
      ) {
        ctx.addIssue(customIssue("missing_field", [index, "roundsLeft"], {}));
      }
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
