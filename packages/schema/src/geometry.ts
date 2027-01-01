import { z } from "zod";
import {
  MAX_COORDINATE,
  MAX_ID_LENGTH,
  MAX_LIGHT_RADIUS,
  MAX_NOTE_LENGTH,
  MAX_POINTS,
} from "./limits.ts";

// A custom `error` in these schemas is the error code that parseVttScene reports.

const coordinateSchema = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);

/** A position in image pixels, as `[x, y]`. */
export const pointSchema = z.tuple([coordinateSchema, coordinateSchema], { error: "wrong_type" });
export type Point = z.infer<typeof pointSchema>;

export function samePoint(a: Point, b: Point): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** Smallest area of a zone, in square pixels: it absorbs the rounding of collinear points. */
export const MIN_ZONE_AREA = 0.01;

function polygonArea(polygon: Point[]): number {
  const origin = polygon[0];
  let previous = polygon.at(-1);
  if (!origin || !previous) return 0;
  let doubled = 0;
  for (const point of polygon) {
    doubled +=
      (previous[0] - origin[0]) * (point[1] - origin[1]) -
      (point[0] - origin[0]) * (previous[1] - origin[1]);
    previous = point;
  }
  return Math.abs(doubled) / 2;
}

/** Fields shared by every element of a scene. */
const elementFields = {
  id: z.string().min(1).max(MAX_ID_LENGTH).describe("Unique in the whole file."),
  note: z.string().max(MAX_NOTE_LENGTH).optional().describe("Shown to the GM during review."),
  confidence: z.number().min(0).max(1).optional(),
};

/** A polyline. It is closed when its last point repeats the first. */
export const wallSchema = z.strictObject({
  ...elementFields,
  points: z
    .array(pointSchema)
    .min(2, { error: "degenerate_geometry", abort: true })
    .max(MAX_POINTS, { abort: true })
    .refine((points) => points.some((point) => !samePoint(point, points[0] ?? point)), {
      error: "degenerate_geometry",
    })
    .describe("Polyline, in pixels of the image."),
});
export type Wall = z.infer<typeof wallSchema>;

const openingFields = { ...elementFields, from: pointSchema, to: pointSchema };

export const doorSchema = z.strictObject({
  ...openingFields,
  type: z.literal("door"),
  state: z.enum(["open", "closed"]),
});

/** It always blocks. The GM reveals it by turning it into a door. */
export const secretDoorSchema = z.strictObject({
  ...openingFields,
  type: z.literal("secret_door"),
  state: z.literal("closed").default("closed"),
});

export const windowSchema = z.strictObject({ ...openingFields, type: z.literal("window") });

/** It replaces the stretch of wall it lies on. */
export const openingSchema = z
  .discriminatedUnion("type", [doorSchema, secretDoorSchema, windowSchema])
  .refine((opening) => !samePoint(opening.from, opening.to), { error: "degenerate_geometry" })
  .describe("Replaces the stretch of wall between its two ends.");
export type Opening = z.infer<typeof openingSchema>;

const radiusSchema = z.number().min(0).max(MAX_LIGHT_RADIUS);

export const lightSchema = z.strictObject({
  ...elementFields,
  position: pointSchema,
  bright: radiusSchema.describe("Radius of bright light, in squares."),
  dim: radiusSchema.describe("Additional radius of dim light beyond the bright one, in squares."),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, { error: "bad_color" })
    .default("#ffffff"),
});
export type Light = z.infer<typeof lightSchema>;

export const zoneSchema = z.strictObject({
  ...elementFields,
  type: z.literal("indoor"),
  polygon: z
    .array(pointSchema)
    .min(3, { error: "degenerate_geometry", abort: true })
    .max(MAX_POINTS, { abort: true })
    .refine((polygon) => polygonArea(polygon) >= MIN_ZONE_AREA, { error: "degenerate_geometry" })
    .describe("Closed implicitly: the first point does not need to be repeated."),
});
export type Zone = z.infer<typeof zoneSchema>;

/** Light outdoors. It belongs to the scene and is not part of the import file. */
export const ambientLightSchema = z.enum(["day", "twilight", "night"]);
export type AmbientLight = z.infer<typeof ambientLightSchema>;
