import { z } from "zod";
import { colorSchema } from "./common.ts";
import type { Path } from "./errors.ts";
import {
  MAX_COORDINATE,
  MAX_ID_LENGTH,
  MAX_LIGHT_RADIUS,
  MAX_NOTE_LENGTH,
  MAX_POINTS,
} from "./limits.ts";

const coordinateSchema = z.number().min(-MAX_COORDINATE).max(MAX_COORDINATE);

/** A position in image pixels, as `[x, y]`. */
export const pointSchema = z.tuple([coordinateSchema, coordinateSchema], { error: "wrong_type" });
export type Point = z.infer<typeof pointSchema>;

export function samePoint(a: Point, b: Point): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

/** Smallest extent of a zone, in square pixels: it absorbs the rounding of collinear points. */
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

/**
 * Tells whether all the points are on a line. The area is not enough, because the parts of a
 * polygon that crosses itself can cancel out: one triangle as large as the limit is accepted too.
 */
function isCollinear(polygon: Point[]): boolean {
  const [x, y] = polygon[0] ?? [0, 0];
  const offsets = polygon.map((point): Point => [point[0] - x, point[1] - y]);
  let far: Point = [0, 0];
  for (const offset of offsets) if (Math.hypot(...offset) > Math.hypot(...far)) far = offset;
  return (
    polygonArea(polygon) < MIN_ZONE_AREA &&
    offsets.every(([dx, dy]) => Math.abs(far[0] * dy - far[1] * dx) / 2 < MIN_ZONE_AREA)
  );
}

/** Id of a wall, opening, light or zone: any text, as in the import file. */
export const elementIdSchema = z.string().min(1).max(MAX_ID_LENGTH);

/** Fields shared by every element of a scene. */
const elementFields = {
  id: elementIdSchema.describe("Unique in the whole file."),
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
  color: colorSchema.default("#ffffff"),
});
export type Light = z.infer<typeof lightSchema>;

export const zoneSchema = z.strictObject({
  ...elementFields,
  type: z.literal("indoor"),
  polygon: z
    .array(pointSchema)
    .min(3, { error: "degenerate_geometry", abort: true })
    .max(MAX_POINTS, { abort: true })
    .refine((polygon) => !isCollinear(polygon), { error: "degenerate_geometry" })
    .describe("Closed implicitly: the first point does not need to be repeated."),
});
export type Zone = z.infer<typeof zoneSchema>;

export type LocatedPoint = [path: Path, point: Point];

/** The points of an element, each with its path inside it. */
export function locatePoints(element: Wall | Opening | Light | Zone): LocatedPoint[] {
  if ("points" in element) return element.points.map((point, i) => [["points", i], point]);
  if ("polygon" in element) return element.polygon.map((point, i) => [["polygon", i], point]);
  if ("position" in element) return [[["position"], element.position]];
  return [
    [["from"], element.from],
    [["to"], element.to],
  ];
}

/** The edges of the image are inside. */
export function isInsideImage([x, y]: Point, image: { width: number; height: number }): boolean {
  return x >= 0 && y >= 0 && x <= image.width && y <= image.height;
}

/** Light outdoors. It belongs to the scene and is not part of the import file. */
export const ambientLightSchema = z.enum(["day", "twilight", "night"]);
export type AmbientLight = z.infer<typeof ambientLightSchema>;
