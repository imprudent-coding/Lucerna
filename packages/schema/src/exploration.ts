import { z } from "zod";
import { idSchema } from "./common.ts";
import { customIssue } from "./errors.ts";
import { MAX_EXPLORATION_CELLS, MAX_IMAGE_SIDE } from "./limits.ts";

const cellCountSchema = z.int().min(1, { abort: true }).max(MAX_EXPLORATION_CELLS, { abort: true });

/** Length of `byteCount` bytes in base64, with padding. */
const encodedLength = (byteCount: number) => 4 * Math.ceil(byteCount / 3);

/**
 * What the party has already seen of one scene: a mask of square cells over the image, starting
 * at its top left corner and independent of the grid.
 */
export const explorationSchema = z
  .strictObject({
    sceneId: idSchema,
    /** Side of a cell, in pixels of the image. */
    cellSize: z.int().min(1).max(MAX_IMAGE_SIDE),
    columns: cellCountSchema,
    rows: cellCountSchema,
    /**
     * One bit per cell, 1 if seen, row by row and from the highest bit of each byte, in base64.
     * The bits left over in the last byte have no meaning.
     */
    seen: z
      .string()
      .max(encodedLength(MAX_EXPLORATION_CELLS / 8), { abort: true })
      .regex(/^[A-Za-z0-9+/]*={0,2}$/, { error: "bad_encoding", abort: true }),
  })
  .superRefine(({ columns, rows, seen }, ctx) => {
    const cells = columns * rows;
    if (cells > MAX_EXPLORATION_CELLS) {
      const max = Math.floor(MAX_EXPLORATION_CELLS / columns);
      ctx.addIssue(customIssue("out_of_range", ["rows"], { of: "value", max }));
      return;
    }
    const byteCount = Math.ceil(cells / 8);
    const length = encodedLength(byteCount);
    const padding = (3 - (byteCount % 3)) % 3;
    if (seen.length !== length) {
      ctx.addIssue(
        customIssue("out_of_range", ["seen"], { of: "length", min: length, max: length }),
      );
    } else if (seen.replace(/=+$/, "").length !== length - padding) {
      ctx.addIssue(customIssue("bad_encoding", ["seen"], {}));
    }
  });
export type Exploration = z.infer<typeof explorationSchema>;
