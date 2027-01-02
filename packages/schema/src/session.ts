import { z } from "zod";
import { idSchema, languageSchema, uniqueList } from "./common.ts";
import { idIssue } from "./errors.ts";
import {
  MAX_COMBATANTS,
  MAX_COORDINATE,
  MAX_IMAGE_SIDE,
  MAX_INITIATIVE,
  MAX_KNOWN_CREATURES,
  MAX_ROUNDS,
} from "./limits.ts";

export const visionModeSchema = z.enum([
  "everything",
  "party",
  "active_only",
  "active_highlighted",
  "frozen",
]);
export type VisionMode = z.infer<typeof visionModeSchema>;

export const combatantSchema = z.strictObject({
  creatureId: idSchema,
  /** Null while the result is awaited. */
  result: z.int().min(-MAX_INITIATIVE).max(MAX_INITIATIVE).nullable(),
});

/** In turn order, which the GM can change whatever the results are. */
export const initiativeSchema = uniqueList(
  combatantSchema,
  MAX_COMBATANTS,
  ({ creatureId }) => creatureId,
  "creatureId",
);

/** Whose turn it is. */
export const turnSchema = z.strictObject({
  round: z.int().min(1).max(MAX_ROUNDS),
  creatureId: idSchema,
});

/** What the players see while it is lowered: an image, with the tips of the campaign. */
export const curtainSchema = z.strictObject({ lowered: z.boolean(), imageId: idSchema.optional() });

const areaSideSchema = z.number().min(1).max(MAX_IMAGE_SIDE);
const areaCornerSchema = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);

/** A rectangle in pixels of the image, from its top left corner. */
export const areaSchema = z.strictObject({
  x: areaCornerSchema,
  y: areaCornerSchema,
  width: areaSideSchema,
  height: areaSideSchema,
});
export type Area = z.infer<typeof areaSchema>;

/** The state of the table, for both screens. */
export const sessionSchema = z
  .strictObject({
    id: idSchema,
    campaignId: idSchema,
    /** The scene on the players' screen. Absent before the first one is shown. */
    sceneId: idSchema.optional(),
    /** The part of that scene that the players' screen fits. Absent for the whole map. */
    framing: areaSchema.optional(),
    /** The scene whose image the players' screen loads in advance, because the GM asked for it. */
    preparedSceneId: idSchema.optional(),
    visionMode: visionModeSchema.default("active_highlighted"),
    /** Without a turn, the order is being prepared. */
    initiative: initiativeSchema.default([]),
    /** Absent when combat has not started. */
    turn: turnSchema.optional(),
    /**
     * The monsters that the players have already seen on the scene shown: only these are in their turn
     * order. One leaves the list when the GM hides it, and all do with the scene.
     */
    knownCreatureIds: uniqueList(idSchema, MAX_KNOWN_CREATURES, (id) => id).default([]),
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
