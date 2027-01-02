import { z } from "zod";
import { idSchema, multiLineSchema, nameSchema } from "./common.ts";
import { customIssue } from "./errors.ts";
import { MAX_LINK_LENGTH, MAX_TEXT_LENGTH, MAX_USES } from "./limits.ts";

export const restSchema = z.enum(["short_rest", "long_rest"]);
export const remainingUsesSchema = z.int().min(0).max(MAX_USES);
const limitFields = { max: z.int().min(1).max(MAX_USES), recovery: restSchema };

const usesSchema = z
  .strictObject({ remaining: remainingUsesSchema, ...limitFields })
  .superRefine(({ remaining, max }, ctx) => {
    if (remaining > max) {
      ctx.addIssue(customIssue("out_of_range", ["remaining"], { of: "value", max }));
    }
  });

const textSchema = multiLineSchema.max(MAX_TEXT_LENGTH);
const linkSchema = z
  .url({ protocol: /^https?$/, normalize: true, error: "bad_link" })
  .max(MAX_LINK_LENGTH);

/** An ability of a creature, written by the GM and never shown to the players. */
export const quickCardSchema = z.strictObject({
  id: idSchema,
  name: nameSchema,
  text: textSchema.default(""),
  /** Absent when the ability has no limit. */
  uses: usesSchema.optional(),
  link: linkSchema.optional(),
});
export type QuickCard = z.infer<typeof quickCardSchema>;

/** A card that does not have its id yet. Its uses start all available. */
export const newQuickCardSchema = z.strictObject({
  name: nameSchema,
  text: textSchema.default(""),
  uses: z.strictObject(limitFields).exactOptional(),
  link: linkSchema.exactOptional(),
});

/** What is absent stays as it is, and null takes it away. The remaining uses stay, within the new maximum. */
export const quickCardChangesSchema = z.strictObject({
  name: nameSchema.exactOptional(),
  text: textSchema.exactOptional(),
  uses: z.strictObject(limitFields).nullable().exactOptional(),
  link: linkSchema.nullable().exactOptional(),
});
