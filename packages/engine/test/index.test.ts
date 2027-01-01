import { expect, test } from "vitest";
import { DEFAULT_TORCH } from "../src/index.ts";

test("the default torch matches the specification", () => {
  expect(DEFAULT_TORCH).toEqual({ bright: 4, dim: 4 });
});
