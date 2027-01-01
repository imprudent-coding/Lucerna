import { z } from "zod";
import { gmNotesSchema, idSchema, nameSchema } from "./common.ts";
import { effectSchema } from "./effect.ts";
import { customIssue, idIssue } from "./errors.ts";
import {
  ambientLightSchema,
  isInsideImage,
  lightSchema,
  locatePoints,
  openingSchema,
  wallSchema,
  zoneSchema,
} from "./geometry.ts";
import { gridSchema } from "./grid.ts";
import {
  MAX_EFFECTS,
  MAX_LIGHTS,
  MAX_OPENINGS,
  MAX_TOTAL_POINTS,
  MAX_WALLS,
  MAX_ZONES,
} from "./limits.ts";
import { imageSizeSchema } from "./vtt-scene.ts";

/**
 * A map with what is anchored to its image. Its geometry follows the rules of an import file, so
 * an imported one is always accepted. Tokens refer to the scene with their `sceneId`.
 */
export const sceneSchema = z
  .strictObject({
    id: idSchema,
    campaignId: idSchema,
    name: nameSchema,
    /** Place in the list of the GM, which sorts by it. Without one, a scene comes first. */
    order: z.int().min(0).exactOptional(),
    gmNotes: gmNotesSchema,
    image: z.strictObject({ fileId: idSchema, ...imageSizeSchema.shape }),
    grid: gridSchema,
    ambientLight: ambientLightSchema,
    walls: z.array(wallSchema).max(MAX_WALLS, { abort: true }).default([]),
    openings: z.array(openingSchema).max(MAX_OPENINGS, { abort: true }).default([]),
    lights: z.array(lightSchema).max(MAX_LIGHTS, { abort: true }).default([]),
    zones: z.array(zoneSchema).max(MAX_ZONES, { abort: true }).default([]),
    effects: z.array(effectSchema).max(MAX_EFFECTS, { abort: true }).default([]),
  })
  .superRefine((scene, ctx) => {
    const { width, height } = scene.image;
    const ids = new Set<string>();
    const checkId = (id: string, list: string, index: number) => {
      if (ids.has(id)) ctx.addIssue(idIssue("duplicate_id", [list, index, "id"], id));
      ids.add(id);
    };

    for (const list of ["walls", "openings", "lights", "zones"] as const) {
      for (const [index, element] of scene[list].entries()) {
        checkId(element.id, list, index);
        for (const [path, point] of locatePoints(element)) {
          if (!isInsideImage(point, scene.image)) {
            ctx.addIssue(
              customIssue("point_outside_image", [list, index, ...path], { width, height }),
            );
          }
        }
      }
    }
    // An effect can start outside the image and reach into it.
    for (const [index, { id }] of scene.effects.entries()) checkId(id, "effects", index);

    let points = 0;
    for (const { points: wall } of scene.walls) points += wall.length;
    for (const { polygon } of scene.zones) points += polygon.length;
    if (points > MAX_TOTAL_POINTS) {
      ctx.addIssue(customIssue("out_of_range", [], { of: "total_points", max: MAX_TOTAL_POINTS }));
    }
  });
export type Scene = z.infer<typeof sceneSchema>;
