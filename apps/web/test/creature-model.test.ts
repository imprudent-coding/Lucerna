import type { Creature } from "@lucerna/schema";
import { expect, test } from "vitest";
import { nextAppearance, searchByName, shownSizeOf } from "../src/gm/creatures/model.ts";

const ogre: Creature = {
  id: "ogre",
  campaignId: "c",
  kind: "monster",
  name: "Ogre",
  gmNotes: "",
  armorClass: 11,
  speed: 8,
  darkvision: 12,
  size: 2,
  initiativeBonus: 0,
  quickCards: [],
  hitPoints: { current: 59, max: 59, temporary: 0 },
  markers: [],
  appearances: [
    { id: "usual", name: "Usual", imageId: "a" },
    { id: "angry", name: "Angry", imageId: "b" },
    { id: "giant", name: "Giant", imageId: "c", size: 4 },
  ],
  defaultAppearanceId: "usual",
  activeAppearanceId: "angry",
};
test("the size of the active appearance wins over that of the creature", () => {
  expect(shownSizeOf(ogre)).toBe(2);
  expect(shownSizeOf({ ...ogre, activeAppearanceId: "giant" })).toBe(4);
});

test("the next appearance starts again after the last", () => {
  expect(nextAppearance(ogre)).toBe("giant");
  expect(nextAppearance({ ...ogre, activeAppearanceId: "giant" })).toBe("usual");
});

test("the search ignores accents and case, and orders the numbers", () => {
  const items = ["Guard 10", "Élan", "Guard 2", "old guard"].map((name) => ({ name }));
  const find = (search: string) => searchByName(items, search, "en").map(({ name }) => name);
  expect(find(" GUARD")).toEqual(["Guard 2", "Guard 10", "old guard"]);
  expect(find("gu 1")).toEqual(["Guard 10"]);
  expect(find("elan")).toEqual(["Élan"]);
  expect(find("")).toHaveLength(4);
});
