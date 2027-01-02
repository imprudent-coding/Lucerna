import { z } from "zod";
import { idSchema, uniqueList } from "./common.ts";
import type { CommandType } from "./commands.ts";
import { hitPointsSchema } from "./creature.ts";
import { explorationSchema } from "./exploration.ts";
import {
  MAX_COMBATANTS,
  MAX_MARKERS,
  MAX_QUICK_CARDS,
  MAX_STEP_CREATURES,
  MAX_USES,
} from "./limits.ts";
import { initiativeSchema, turnSchema } from "./session.ts";
import { statusMarkerSchema, statusMarkersSchema } from "./status-marker.ts";

/**
 * The commands that `undo` takes back: all those that change the initiative, the turn, hit points, markers,
 * the uses of a quick card or the fog. `edit_creature` is one only when it changes the maximum of hit points.
 */
const UNDOABLE = [
  "add_combatants",
  "remove_combatants",
  "set_initiative",
  "reorder_initiative",
  "start_combat",
  "next_turn",
  "previous_turn",
  "end_combat",
  "apply_damage",
  "apply_healing",
  "set_temporary_hit_points",
  "set_hit_points",
  "set_death_saves",
  "edit_creature",
  "add_marker",
  "remove_marker",
  "set_quick_card_uses",
  "take_rest",
  "paint_fog",
  "clear_fog",
  "clear_exploration",
] as const satisfies readonly CommandType[];

const summaryFields = {
  /** The revision of the campaign that the command made. */
  id: z.int().min(1),
  command: z.enum(UNDOABLE),
  /** Whom it was about, for the GM to recognize it. Some can have been deleted since. */
  creatureIds: uniqueList(idSchema, MAX_COMBATANTS, (id) => id),
  /** The markers that this command took away because their time was over. */
  expired: z
    .array(z.strictObject({ creatureId: idSchema, marker: statusMarkerSchema }))
    .max(MAX_STEP_CREATURES * MAX_MARKERS, { abort: true }),
};

/** The last thing done that can be undone, for the GM only. The interface makes the sentence. */
export const stepSummarySchema = z.strictObject(summaryFields);
export type StepSummary = z.infer<typeof stepSummarySchema>;

/** How things were before a command, as the server keeps them. Absent is what it did not change. */
export const undoStepSchema = z.strictObject({
  ...summaryFields,
  before: z.strictObject({
    creatures: uniqueList(
      z.strictObject({
        creatureId: idSchema,
        hitPoints: hitPointsSchema.exactOptional(),
        markers: statusMarkersSchema.exactOptional(),
        /** Only the uses, so that a card edited since keeps its new text. */
        uses: uniqueList(
          z.strictObject({ cardId: idSchema, remaining: z.int().min(0).max(MAX_USES) }),
          MAX_QUICK_CARDS,
          ({ cardId }) => cardId,
          "cardId",
        ).exactOptional(),
      }),
      MAX_STEP_CREATURES,
      ({ creatureId }) => creatureId,
      "creatureId",
    ).exactOptional(),
    combat: z
      .strictObject({ initiative: initiativeSchema, turn: turnSchema.exactOptional() })
      .exactOptional(),
    fog: z
      .strictObject({
        sceneId: idSchema,
        /** Absent if the scene had none. */
        exploration: explorationSchema.exactOptional(),
      })
      .exactOptional(),
  }),
});
export type UndoStep = z.infer<typeof undoStepSchema>;
