import type { z } from "zod";
import { ErrorList, type SceneError } from "./errors.ts";

export type EntityResult<Entity> =
  { ok: true; entity: Entity } | { ok: false; errors: SceneError[]; truncated: boolean };

/** Validates an entity, with the same errors as `parseVttScene`. It never throws on bad input. */
export function parseEntity<Entity>(
  schema: z.ZodType<Entity>,
  input: unknown,
): EntityResult<Entity> {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, entity: result.data };
  const errors = new ErrorList();
  errors.addIssues(result.error.issues, input, []);
  return errors.result();
}
