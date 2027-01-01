import { expect, test } from "vitest";
import { toInitials } from "../src/rendering/initials.ts";

test.each([
  ["Goblin", "G"],
  ["goblin 12", "G1"],
  ["Élan the Bright", "ÉT"],
  ["  (old) — wolf", "OW"],
  ["𝒜rc", "𝒜"],
  ["?!", ""],
])("the initials of %j are %j", (name, initials) => {
  expect(toInitials(name)).toBe(initials);
});
