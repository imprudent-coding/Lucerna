import { expect, test } from "vitest";
import { SCENE_FORMAT } from "../src/index.ts";

test("the scene format matches the specification", () => {
  expect(SCENE_FORMAT).toBe("vtt-scene");
});
