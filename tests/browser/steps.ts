import { randomBytes } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { pointOf } from "./drawing.ts";
import type { ImageFile, Square, TestMap } from "./images.ts";
import type { Server } from "./server.ts";

// What a GM does, found by role and name as a person or a screen reader would.

export async function createAdministrator(page: Page, server: Server): Promise<void> {
  await page.goto(server.address);
  await page.getByLabel("Setup code", { exact: true }).fill(server.setupCode);
  await page.getByLabel("Name", { exact: true }).fill("Ada");
  await page.getByLabel("Password", { exact: true }).fill(randomBytes(12).toString("hex"));
  await page.getByRole("button", { name: "Create the administrator" }).click();
  await expect(page.getByRole("heading", { name: "Campaigns", exact: true })).toBeVisible();
}

/** Ends on the table of the new campaign. */
export async function createCampaign(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name: "New campaign" }).click();
  const dialog = page.getByRole("dialog", { name: "New campaign" });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  await dialog.getByRole("button", { name: "Create the campaign" }).click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expectConnected(page);
}

/** Ends with the tool of the scale open. */
export async function createFirstScene(page: Page, map: TestMap): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("main").getByRole("button", { name: "New scene from an image" }).click();
  await (await chooser).setFiles(map.file);
  await expect(page.getByRole("complementary", { name: "Scale and grid" })).toBeVisible();
}

/** Accepts the grid that the program finds in the drawing, after checking that it is the right one. */
export async function confirmFoundGrid(page: Page, map: TestMap): Promise<void> {
  const panel = page.getByRole("complementary", { name: "Scale and grid" });
  await expect(panel.getByText("A grid was found in the drawing")).toBeVisible();
  await panel.getByRole("button", { name: "Use this grid" }).click();
  await expect(panel).toBeHidden();
  await expect(
    page.getByText(`Grid saved: ${map.columns} × ${map.rows} squares.`, { exact: true }),
  ).toBeVisible();
}

export async function openPanel(page: Page, name: string): Promise<void> {
  await page.getByRole("tab", { name, exact: true }).click();
}

/** Needs the panel of the creatures. */
export async function createCreature(
  page: Page,
  kind: "character" | "monster or NPC",
  name: string,
  picture: ImageFile,
): Promise<void> {
  await page.getByRole("button", { name: `New ${kind}` }).click();
  const dialog = page.getByRole("dialog", { name: `New ${kind}` });
  await dialog.getByLabel("Name", { exact: true }).fill(name);
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Add pictures" }).click();
  await (await chooser).setFiles(picture);
  // The button waits for the picture, and a message about the scene can be over it for some seconds.
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Needs the panel of the creatures. */
export async function placeCreature(
  page: Page,
  map: TestMap,
  name: string,
  square: Square,
): Promise<void> {
  await page.getByRole("button", { name: `Place ${name} on the map` }).click();
  const { x, y } = await pointOf(page, map, square, 0.2);
  await page.mouse.click(x, y);
  await expectSelected(page, name, square);
}

/** Drops it a little aside from the center of the square, where the grid must take it. */
export async function dragToken(
  page: Page,
  map: TestMap,
  name: string,
  from: Square,
  to: Square,
): Promise<void> {
  const [start, end] = [await pointOf(page, map, from), await pointOf(page, map, to, 0.3)];
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 10 });
  await page.mouse.up();
  await expectSelected(page, name, to);
}

/** With the keyboard, one square to the right. The token must be selected. */
export async function moveTokenRight(page: Page, name: string, from: Square): Promise<void> {
  await page.getByRole("group", { name: "Map", exact: true }).press("ArrowRight");
  await expectSelected(page, name, { ...from, column: from.column + 1 });
}

export async function expectSelected(page: Page, name: string, square: Square): Promise<void> {
  const text = `${name}: column ${square.column}, row ${square.row}`;
  await expect(page.getByRole("status").filter({ hasText: text })).toBeVisible();
}

export async function showThisScene(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Show this scene" }).click();
  await expect(page.getByText("The players see this scene", { exact: true })).toBeVisible();
}

/** Needs the panel of the players. Returns the address. */
export async function createPlayersLink(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Create the link" }).click();
  return page.getByLabel("Link", { exact: true }).inputValue();
}

export async function expectConnected(page: Page): Promise<void> {
  await expect(page.getByRole("status").getByText("Connected", { exact: true })).toBeVisible();
}

export async function expectConnectionLost(page: Page): Promise<void> {
  await expect(page.getByText("Connection lost, trying again…", { exact: true })).toBeVisible();
}

/** Changes only if the page is loaded again. */
export const loadTime = (page: Page) => page.evaluate<number>("performance.timeOrigin");
