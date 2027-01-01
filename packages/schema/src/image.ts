import { z } from "zod";
import { idSchema, singleLineSchema } from "./common.ts";
import { MAX_FILE_NAME_LENGTH } from "./limits.ts";
import { imageSizeSchema } from "./vtt-scene.ts";

/** A `token` image is for the appearances, and is kept small. */
export const imageKindSchema = z.enum(["map", "token"]);
export type ImageKind = z.infer<typeof imageKindSchema>;

/** An uploaded image, as the server converted it. Scenes and appearances refer to its id. */
export const imageSchema = z.strictObject({
  id: idSchema,
  campaignId: idSchema,
  kind: imageKindSchema,
  format: z.enum(["jpeg", "webp"]),
  /** What the file was called, or nothing. Only a label, which can suggest a grid such as 33x20. */
  name: singleLineSchema.max(MAX_FILE_NAME_LENGTH),
  /** Of the converted image: in a scene, all the coordinates refer to it. */
  ...imageSizeSchema.shape,
  bytes: z.int().min(1),
});
export type Image = z.infer<typeof imageSchema>;
