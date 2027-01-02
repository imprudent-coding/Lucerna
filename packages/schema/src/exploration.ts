import { z } from "zod";
import { idSchema } from "./common.ts";
import { customIssue } from "./errors.ts";
import { MAX_EXPLORATION_CELLS, MAX_IMAGE_SIDE } from "./limits.ts";
import { checkMask, maskSchema } from "./mask.ts";

const cellCountSchema = z.int().min(1, { abort: true }).max(MAX_EXPLORATION_CELLS, { abort: true });

/**
 * What the party has already seen of one scene, and the fog that the GM painted on it: masks of square
 * cells over the image, starting at its top left corner and independent of the grid. Each place is as the
 * first of these says: covered, seen now, explored or revealed, never seen. See docs/decisions/0027.
 */
export const explorationSchema = z
  .strictObject({
    sceneId: idSchema,
    /** Side of a cell, in pixels of the image. */
    cellSize: z.int().min(1).max(MAX_IMAGE_SIDE),
    columns: cellCountSchema,
    rows: cellCountSchema,
    seen: maskSchema,
    /** Painted by the GM: the players see nothing there, even where a character looks. */
    covered: maskSchema.optional(),
    /** Painted by the GM: as if it had been explored. It never shows a token. */
    revealed: maskSchema.optional(),
  })
  .superRefine((exploration, ctx) => {
    const { columns, rows } = exploration;
    const cells = columns * rows;
    if (cells > MAX_EXPLORATION_CELLS) {
      const max = Math.floor(MAX_EXPLORATION_CELLS / columns);
      ctx.addIssue(customIssue("out_of_range", ["rows"], { of: "value", max }));
      return;
    }
    for (const key of ["seen", "covered", "revealed"] as const) {
      const mask = exploration[key];
      if (mask === undefined) continue;
      const { length, isPadded } = checkMask(mask, cells);
      if (mask.length !== length) {
        ctx.addIssue(
          customIssue("out_of_range", [key], { of: "length", min: length, max: length }),
        );
      } else if (!isPadded) ctx.addIssue(customIssue("bad_encoding", [key], {}));
    }
  });
export type Exploration = z.infer<typeof explorationSchema>;
