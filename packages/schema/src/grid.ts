import { z } from "zod";
import { MAX_COORDINATE, MAX_IMAGE_SIDE, MIN_GRID_SIZE } from "./limits.ts";

const offsetSchema = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE).default(0);

export const squareGridSchema = z
  .strictObject({
    size: z.number().min(MIN_GRID_SIZE).max(MAX_IMAGE_SIDE),
    offsetX: offsetSchema,
    offsetY: offsetSchema,
  })
  .describe("Square grid: side of a square and position of one of its corners, in pixels.");

/** The grid of a scene. Another grid type becomes a union here. */
export const gridSchema = squareGridSchema;

export type Grid = z.infer<typeof gridSchema>;
