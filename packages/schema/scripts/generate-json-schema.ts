import { writeFileSync } from "node:fs";
import { vttSceneJsonSchema } from "../src/json-schema.ts";

writeFileSync(
  new URL("../json/vtt-scene.v1.schema.json", import.meta.url),
  JSON.stringify(vttSceneJsonSchema(), null, 2),
);
