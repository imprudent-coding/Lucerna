import type { Creature, Token } from "@lucerna/schema";
import { expect, test } from "vitest";
import {
  makeDefault,
  nextAppearance,
  removeAppearance,
  resize,
  searchByName,
  shownSizeOf,
  sizeOf,
  type Owner,
} from "../src/gm/creatures/model.ts";

const ogre: Creature = {
  id: "ogre",
  campaignId: "c",
  kind: "monster",
  name: "Ogre",
  gmNotes: "",
  armorClass: 11,
  speed: 8,
  darkvision: 12,
  initiativeBonus: 0,
  quickCards: [],
  hitPoints: { current: 59, max: 59, temporary: 0 },
  markers: [],
  appearances: [
    { id: "usual", name: "Usual", imageId: "a", size: 2 },
    { id: "angry", name: "Angry", imageId: "b" },
    { id: "giant", name: "Giant", imageId: "c", size: 4 },
  ],
  defaultAppearanceId: "usual",
  activeAppearanceId: "angry",
};
const owner: Owner = { kind: "creature", entity: ogre };
const ref = { kind: "creature", id: "ogre" };
const token = (id: string, creatureId: string, size: number): Token => ({
  id,
  sceneId: "s",
  creatureId,
  position: [0, 0],
  size,
  hidden: false,
  controlledBy: [],
});

test("the size of a creature is that of its default appearance", () => {
  expect(sizeOf(ogre)).toBe(2);
  expect(shownSizeOf(ogre)).toBe(2);
  expect(shownSizeOf({ ...ogre, activeAppearanceId: "giant" })).toBe(4);
  expect(sizeOf({ ...ogre, defaultAppearanceId: "angry" })).toBe(1);
});

test("a new size reaches the tokens that have another", () => {
  const tokens = [token("1", "ogre", 2), token("2", "ogre", 3), token("3", "other", 1)];
  expect(resize(owner, 3, tokens)).toEqual([
    { type: "edit_appearance", owner: ref, appearanceId: "usual", changes: { size: 3 } },
    { type: "set_token_size", tokenId: "1", size: 3 },
  ]);
});

test("another default appearance does not change the size of the creature", () => {
  const size = {
    type: "edit_appearance",
    owner: ref,
    appearanceId: "angry",
    changes: { size: 2 },
  };
  expect(makeDefault(owner, "angry")).toEqual([
    size,
    { type: "edit_creature", creatureId: "ogre", changes: { defaultAppearanceId: "angry" } },
  ]);
  expect(makeDefault(owner, "giant")).toHaveLength(1);
  expect(removeAppearance(owner, "usual")).toEqual([
    size,
    { type: "remove_appearance", owner: ref, appearanceId: "usual" },
  ]);
  expect(removeAppearance(owner, "angry")).toHaveLength(1);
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
