import { z } from "zod";
import { idSchema, uniqueList } from "./common.ts";
import { pointSchema } from "./geometry.ts";
import { MAX_CONTROLLERS, MAX_TOKEN_SIZE, MIN_TOKEN_SIZE } from "./limits.ts";

/** Side of a token, in squares. */
export const tokenSizeSchema = z.number().min(MIN_TOKEN_SIZE).max(MAX_TOKEN_SIZE);

/** A creature placed on a scene. */
export const tokenSchema = z.strictObject({
  id: idSchema,
  sceneId: idSchema,
  creatureId: idSchema,
  /** Center of the token, in pixels of the image. */
  position: pointSchema,
  size: tokenSizeSchema,
  /** A hidden token is known to the GM only. */
  hidden: z.boolean(),
  /** Users who can move it, besides the GM. */
  controlledBy: uniqueList(idSchema, MAX_CONTROLLERS, (id) => id).default([]),
});
export type Token = z.infer<typeof tokenSchema>;
