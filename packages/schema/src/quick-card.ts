import { z } from "zod";
import { idSchema, multiLineSchema, nameSchema } from "./common.ts";
import { customIssue } from "./errors.ts";
import { MAX_LINK_LENGTH, MAX_TEXT_LENGTH, MAX_USES } from "./limits.ts";

const usesSchema = z
  .strictObject({
    remaining: z.int().min(0).max(MAX_USES),
    max: z.int().min(1).max(MAX_USES),
    recovery: z.enum(["short_rest", "long_rest"]),
  })
  .superRefine(({ remaining, max }, ctx) => {
    if (remaining > max) {
      ctx.addIssue(customIssue("out_of_range", ["remaining"], { of: "value", max }));
    }
  });

/** An ability of a creature, written by the GM and never shown to the players. */
export const quickCardSchema = z.strictObject({
  id: idSchema,
  name: nameSchema,
  text: multiLineSchema.max(MAX_TEXT_LENGTH).default(""),
  /** Absent when the ability has no limit. */
  uses: usesSchema.optional(),
  link: z
    .url({ protocol: /^https?$/, normalize: true, error: "bad_link" })
    .max(MAX_LINK_LENGTH)
    .optional(),
});
export type QuickCard = z.infer<typeof quickCardSchema>;
