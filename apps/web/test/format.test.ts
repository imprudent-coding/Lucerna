import type { DistanceUnit, Language } from "@lucerna/schema";
import { expect, test } from "vitest";
import { defaultDistanceUnit, formatDistance, formatNumber } from "../src/i18n/format.ts";

test("numbers follow the language", () => {
  expect(formatNumber(12345.5, "en")).toBe("12,345.5");
  expect(formatNumber(12345.5, "it")).toBe("12.345,5");
});

test("the default unit follows the language", () => {
  expect(defaultDistanceUnit("it")).toBe("metres");
  expect(defaultDistanceUnit("en")).toBe("feet");
});

test.each<[number, Language, DistanceUnit | undefined, string]>([
  [6, "en", undefined, "30 ft"],
  [6, "it", undefined, "9 m"],
  [1, "it", "metres", "1,5 m"],
  [1, "en", "metres", "1.5 m"],
  [6, "it", "feet", "30 ft"],
  [0.5, "it", "metres", "0,75 m"],
  [0, "en", "feet", "0 ft"],
])("%d squares in %s, unit %s", (squares, language, unit, expected) => {
  // Intl separates the unit with a no-break space in some languages.
  expect(formatDistance(squares, language, unit).replace(/\s/g, " ")).toBe(expected);
});
