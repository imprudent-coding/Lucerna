import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { expect, test } from "vitest";
import { vttSceneJsonSchema } from "../src/json-schema.ts";
import { invalidFiles, validFiles } from "./fixtures.ts";

const committed = JSON.parse(
  readFileSync(new URL("../json/vtt-scene.v1.schema.json", import.meta.url), "utf8"),
) as object;
const validate = new Ajv2020({ strict: true, strictTuples: false }).compile(committed);

test("the committed file is up to date: run `pnpm --filter @lucerna/schema generate`", () => {
  expect(committed).toEqual(JSON.parse(JSON.stringify(vttSceneJsonSchema())));
});

test.each(Object.entries(validFiles))("accepts %s", (_, input) => {
  expect(validate(input), JSON.stringify(validate.errors)).toBe(true);
});

test.each(Object.entries(invalidFiles))("agrees on %s", (_, { input, passesJsonSchema }) => {
  expect(validate(input)).toBe(passesJsonSchema ?? false);
});
