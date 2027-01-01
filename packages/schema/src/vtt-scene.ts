import { z } from "zod";
import { lightSchema, openingSchema, wallSchema, zoneSchema } from "./geometry.ts";
import { gridSchema } from "./grid.ts";
import { MAX_IMAGE_SIDE, MAX_LIGHTS, MAX_OPENINGS, MAX_WALLS, MAX_ZONES } from "./limits.ts";

/** Value of the `format` field in every scene file. */
export const SCENE_FORMAT = "vtt-scene";
export const SCENE_VERSION = 1;

// Aborting keeps the points from being checked against a size that is not valid.
const sideSchema = z.int().min(1, { abort: true }).max(MAX_IMAGE_SIDE, { abort: true });

export const imageSizeSchema = z
  .strictObject({ width: sideSchema, height: sideSchema })
  .describe("Size of the analyzed image, in pixels.");
export type ImageSize = z.infer<typeof imageSizeSchema>;

/**
 * Structure of the file. It does not check the rules that involve several elements, so files are
 * read with `parseVttScene`.
 */
export const vttSceneSchema = z.strictObject({
  format: z.literal(SCENE_FORMAT),
  version: z.literal(SCENE_VERSION),
  image: imageSizeSchema,
  grid: gridSchema,
  walls: z.array(wallSchema).max(MAX_WALLS).default([]),
  openings: z.array(openingSchema).max(MAX_OPENINGS).default([]),
  lights: z.array(lightSchema).max(MAX_LIGHTS).default([]),
  zones: z.array(zoneSchema).max(MAX_ZONES).default([]),
});
export type VttScene = z.infer<typeof vttSceneSchema>;
