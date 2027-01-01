import { z } from "zod";
import { customIssue } from "./errors.ts";
import { MAX_DISTANCE, MAX_GM_NOTES_LENGTH, MAX_ID_LENGTH, MAX_NAME_LENGTH } from "./limits.ts";

// A custom `error` in the schemas is the error code reported to the caller.

/**
 * Opaque id of an entity, of an item inside one or of an uploaded file. The allowed characters
 * keep paths and URLs out.
 */
export const idSchema = z
  .string()
  .min(1)
  .max(MAX_ID_LENGTH)
  .regex(/^[A-Za-z0-9_-]*$/, { error: "bad_id" });

export const nameSchema = z.string().trim().min(1).max(MAX_NAME_LENGTH);

/** For the GM only: never sent to the players' screen. */
export const gmNotesSchema = z.string().max(MAX_GM_NOTES_LENGTH).default("");

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: "bad_color" });

/** A length in squares, whatever unit the campaign shows. */
export const distanceSchema = z.number().min(0).max(MAX_DISTANCE);

export const languageSchema = z.enum(["en", "it"]);
export type Language = z.infer<typeof languageSchema>;

/** A list where no id appears twice. `idPath` is where the id is inside an item. */
export function uniqueList<Item>(
  itemSchema: z.ZodType<Item>,
  max: number,
  idOf: (item: Item) => string,
  ...idPath: string[]
) {
  return z
    .array(itemSchema)
    .max(max, { abort: true })
    .superRefine((items, ctx) => {
      const ids = new Set<string>();
      for (const [index, item] of items.entries()) {
        const id = idOf(item);
        if (ids.has(id)) ctx.addIssue(customIssue("duplicate_id", [index, ...idPath], { id }));
        ids.add(id);
      }
    });
}
