import { expect } from "@playwright/test";
import { expectMap, expectNoToken, expectTokenAt } from "./drawing.ts";
import { test } from "./fixtures.ts";
import { createMap, createTokenPicture } from "./images.ts";
import { tracesOfCreature } from "./received.ts";
import {
  confirmFoundGrid,
  createAdministrator,
  createCampaign,
  createCreature,
  createFirstScene,
  createPlayersLink,
  dragToken,
  expectConnected,
  expectConnectionLost,
  loadTime,
  moveTokenRight,
  openPanel,
  placeCreature,
  showThisScene,
} from "./steps.ts";

const HERO = { name: "Ysolde", hue: 300 };
const MONSTER = { name: "Lurking Grimmaw", hue: 180 };
const START = { column: 9, row: 8 };
const AMBUSH = { column: 13, row: 6 };
const END = { column: 17, row: 12 };
const AFTER_RESTART = { column: 18, row: 12 };

test("the GM moves a token, the players' screen follows, and everything survives a restart", async ({
  server,
  gm,
  players,
}) => {
  const map = await createMap("Old mill", 7);

  await test.step("from an empty server to a scene with a character", async () => {
    await createAdministrator(gm.page, server);
    await createCampaign(gm.page, "The lantern road");
    await createFirstScene(gm.page, map);
    await confirmFoundGrid(gm.page, map);
    await expectMap(gm.page, map);
    await openPanel(gm.page, "Creatures");
    const picture = await createTokenPicture("hero", HERO.hue);
    await createCreature(gm.page, "character", HERO.name, picture);
    await placeCreature(gm.page, map, HERO.name, START);
    await expectTokenAt(gm.page, map, HERO.hue, START);
  });

  await test.step("the players open their link and see the scene", async () => {
    await openPanel(gm.page, "Players");
    await players.page.goto(await createPlayersLink(gm.page));
    await expect(players.page.getByText("The game is about to begin")).toBeVisible();
    await showThisScene(gm.page);
    await expectMap(players.page, map);
    await expectTokenAt(players.page, map, HERO.hue, START);
  });

  await test.step("a monster is hidden when it is placed", async () => {
    await openPanel(gm.page, "Creatures");
    const picture = await createTokenPicture("monster", MONSTER.hue);
    await createCreature(gm.page, "monster or NPC", MONSTER.name, picture);
    await placeCreature(gm.page, map, MONSTER.name, AMBUSH);
    await expectTokenAt(gm.page, map, MONSTER.hue, AMBUSH);
  });
  const secrets = tracesOfCreature(gm.received, MONSTER.name);
  // Name, creature, appearance, picture and token.
  expect(secrets).toHaveLength(5);

  const expectBothScreens = async (hero: typeof START) => {
    await expectMap(gm.page, map);
    await expectTokenAt(gm.page, map, HERO.hue, hero);
    await expectTokenAt(gm.page, map, MONSTER.hue, AMBUSH);
    await expectMap(players.page, map);
    await expectTokenAt(players.page, map, HERO.hue, hero);
    await expectNoToken(players.page, map, MONSTER.hue);
    expect(await players.received.find(secrets)).toEqual([]);
  };

  await test.step("the token moves on both screens", async () => {
    await dragToken(gm.page, map, HERO.name, START, END);
    await expectBothScreens(END);
  });

  const loads = [await loadTime(gm.page), await loadTime(players.page)];
  await test.step("both screens recover by themselves after the server is killed", async () => {
    await server.kill();
    await expectConnectionLost(gm.page);
    await server.start();
    await expectConnected(gm.page);
    await expectBothScreens(END);
    await moveTokenRight(gm.page, HERO.name, END);
    await expectBothScreens(AFTER_RESTART);
    expect([await loadTime(gm.page), await loadTime(players.page)]).toEqual(loads);
  });

  await test.step("everything is there after loading both pages again", async () => {
    await gm.page.reload();
    await players.page.reload();
    await expect(gm.page.getByRole("heading", { name: "The lantern road" })).toBeVisible();
    await expect(gm.page.getByText("The players see this scene", { exact: true })).toBeVisible();
    await expectBothScreens(AFTER_RESTART);
  });

  // Otherwise a mistake in the search would make the checks above pass.
  await test.step("the monster reaches the players when the GM shows it", async () => {
    await gm.page.getByRole("button", { name: MONSTER.name, exact: true }).click();
    await gm.page.keyboard.press("t");
    await gm.page.getByRole("menuitem", { name: "Show to the players" }).click();
    await expectTokenAt(players.page, map, MONSTER.hue, AMBUSH);
    expect(await players.received.find(secrets)).not.toEqual([]);
  });
});
