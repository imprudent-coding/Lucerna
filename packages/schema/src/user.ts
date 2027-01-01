import { z } from "zod";
import { idSchema, languageSchema, nameSchema, singleLineSchema } from "./common.ts";
import { MAX_PASSWORD_HASH_LENGTH } from "./limits.ts";

export const roleSchema = z.enum(["administrator", "gm", "player"]);
export type Role = z.infer<typeof roleSchema>;

/** A user as it can leave the server. */
export const publicUserSchema = z.strictObject({
  id: idSchema,
  name: nameSchema,
  role: roleSchema,
  /** Absent until the user chooses one: the interface follows the browser. */
  language: languageSchema.optional(),
  disabled: z.boolean().default(false),
});
export type PublicUser = z.infer<typeof publicUserSchema>;

/** A user as stored. It never leaves the server: see `toPublicUser`. */
export const userSchema = publicUserSchema.extend({
  passwordHash: singleLineSchema.min(1).max(MAX_PASSWORD_HASH_LENGTH),
});
export type User = z.infer<typeof userSchema>;

/** Needed because TypeScript accepts a `User`, hash included, where a `PublicUser` is expected. */
export function toPublicUser({ id, name, role, language, disabled }: User): PublicUser {
  return { id, name, role, language, disabled };
}
