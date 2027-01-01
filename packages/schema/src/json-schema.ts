import { z } from "zod";
import { vttSceneSchema } from "./vtt-scene.ts";

/** JSON Schema of the file as written, where the fields with a default are optional. */
export function vttSceneJsonSchema() {
  return z.toJSONSchema(vttSceneSchema.meta({ title: "vtt-scene version 1" }), { io: "input" });
}
