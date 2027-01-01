import { expect, test } from "vitest";
import { nextNames } from "../src/names.ts";

test("numbers go on after the highest, however many creatures there are", () => {
  const used = Array.from({ length: 300_000 }, (_, index) => `Guard ${index + 1}`).reverse();
  expect(nextNames("Guard", used, 2)).toEqual(["Guard 300001", "Guard 300002"]);
});
