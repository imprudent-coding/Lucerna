import { z } from "zod";
import { colorSchema, distanceSchema, idSchema } from "./common.ts";
import { pointSchema } from "./geometry.ts";
import { MAX_DISTANCE, MAX_ROUNDS, MIN_EFFECT_SIZE } from "./limits.ts";

const sizeSchema = z.number().min(MIN_EFFECT_SIZE).max(MAX_DISTANCE);
/** Degrees clockwise from the right side of the image. */
const directionSchema = z.number().min(0).max(360);

/** Sizes are in squares. The effect's position is the center, or the origin of a cone or line. */
export const effectShapeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("cone"), length: sizeSchema, direction: directionSchema }),
  /** A radius of 0 is for a light that is only dim. */
  z.strictObject({ type: z.literal("circle"), radius: distanceSchema }),
  z.strictObject({
    type: z.literal("line"),
    length: sizeSchema,
    width: sizeSchema,
    direction: directionSchema,
  }),
  z.strictObject({ type: z.literal("cube"), side: sizeSchema }),
]);
export type EffectShape = z.infer<typeof effectShapeSchema>;

export const effectDurationSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("instant") }),
  z.strictObject({ type: z.literal("rounds"), roundsLeft: z.int().min(0).max(MAX_ROUNDS) }),
  z.strictObject({ type: z.literal("until_removed") }),
]);
export type EffectDuration = z.infer<typeof effectDurationSchema>;

const effectFields = {
  id: idSchema,
  /** In pixels of the image. */
  position: pointSchema,
  shape: effectShapeSchema,
  duration: effectDurationSchema,
  /** The effect follows this creature, and uses `position` if it has no token on the scene. */
  attachedCreatureId: idSchema.optional(),
};

/** An effect on the map, as data only. */
export const effectSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...effectFields, type: z.literal("area"), color: colorSchema }),
  z.strictObject({
    ...effectFields,
    type: z.literal("animation"),
    source: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("built_in"), name: idSchema }),
      z.strictObject({ type: z.literal("video"), fileId: idSchema }),
    ]),
  }),
  /** The shape is in bright light, and `dim` is the additional distance in dim light. */
  z.strictObject({
    ...effectFields,
    type: z.literal("light"),
    dim: distanceSchema,
    color: colorSchema,
  }),
  /** `blocked` stops sight, like fog; `dark` is darkness that light does not reach. */
  z.strictObject({
    ...effectFields,
    type: z.literal("visibility"),
    sight: z.enum(["blocked", "dark"]),
  }),
]);
export type Effect = z.infer<typeof effectSchema>;
