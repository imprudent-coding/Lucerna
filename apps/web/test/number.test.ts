import { expect, test } from "vitest";
import { parseNumber, writeNumber } from "../src/i18n/format.ts";

test.each([
  ["110,35", 110.35, 110.35],
  ["110.35", 110.35, 110.35],
  ["1,000", 1000, 1],
  ["1.000", 1, 1000],
  ["0,125", 0.125, 0.125],
  ["0.125", 0.125, 0.125],
  [" 7 ", 7, 7],
  ["-1,5", -1.5, -1.5],
  ["7.", 7, 7],
  [".5", 0.5, 0.5],
  ["", null, null],
  ["-", null, null],
  ["7x", null, null],
  ["1e3", null, null],
  ["1,2,3", null, null],
  ["1,000.5", null, null],
])("%j is %j in English and %j in Italian", (text, english, italian) => {
  expect(parseNumber(text, "en")).toBe(english);
  expect(parseNumber(text, "it")).toBe(italian);
});

test("a written number is read again as the same", () => {
  expect(writeNumber(110.35, "it")).toBe("110,35");
  for (const value of [0, 7, -2.5, 110.35, 99.125, 1234.5]) {
    for (const language of ["en", "it"] as const) {
      expect(parseNumber(writeNumber(value, language), language)).toBe(value);
    }
  }
});
