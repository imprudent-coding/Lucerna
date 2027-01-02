import { expect, type Page } from "@playwright/test";
import { pointAt } from "./drawing.ts";
import type { Place, TestMap } from "./images.ts";

// What a GM does to draw on the map. The places are in squares.

type Tool = "Select" | "Walls" | "Room" | "Doors" | "Lights" | "Indoors";

const panelOf = (page: Page) => page.getByRole("complementary", { name: "Edit the map" });
const buttonOf = (page: Page, name: string) =>
  panelOf(page).getByRole("button", { name, exact: true });

/** Nothing of the map is then under the pointer. */
const leaveMap = (page: Page) => page.getByRole("heading", { level: 1 }).hover();

export async function openEditor(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Edit the map" }).click();
  await expect(panelOf(page)).toBeVisible();
  await rest(page);
}

export async function leaveEditor(page: Page): Promise<void> {
  await buttonOf(page, "Back to play").click();
  await expect(panelOf(page)).toBeHidden();
  await leaveMap(page);
}

export async function chooseTool(page: Page, tool: Tool): Promise<void> {
  const button = panelOf(page).getByRole("group", { name: "Editing tools" }).getByRole("button", { name: tool, exact: true }); // prettier-ignore
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
}

/** With nothing selected, so that the map shows only what is drawn on it. */
export async function rest(page: Page): Promise<void> {
  await chooseTool(page, "Select");
  await leaveMap(page);
}

export async function press(page: Page, name: string): Promise<void> {
  await buttonOf(page, name).click();
}

export async function clickAt(page: Page, map: TestMap, place: Place): Promise<void> {
  const { x, y } = await pointAt(page, map, place);
  await page.mouse.click(x, y);
}

async function drag(page: Page, map: TestMap, from: Place, to: Place): Promise<void> {
  const [start, end] = [await pointAt(page, map, from), await pointAt(page, map, to)];
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
}

/** Ends when the editor says that it was done, in the line over the map. */
async function expectSaid(page: Page, text: string | RegExp): Promise<void> {
  await expect(page.locator(".editor-status").getByRole("status")).toHaveText(text);
}

/** Aims a little beside the corners: the grid, or a wall already there, has to take them. */
const beside = ([x, y]: Place, by: number): Place => [x + by, y + by];

export async function drawRoom(page: Page, map: TestMap, from: Place, to: Place): Promise<void> {
  await chooseTool(page, "Room");
  await drag(page, map, beside(from, 0.12), beside(to, -0.12));
  await expectSaid(page, /^Room of .* squares saved\.$/);
}

/** An irregular shape, closed by a click on its first corner. Snapping is off meanwhile. */
export async function drawCave(page: Page, map: TestMap, corners: readonly Place[]): Promise<void> {
  await chooseTool(page, "Walls");
  await press(page, "Snap to corners, walls and grid");
  for (const corner of [...corners, ...corners.slice(0, 1)]) await clickAt(page, map, corner);
  await expectSaid(page, "Wall saved.");
  await press(page, "Snap to corners, walls and grid");
}

export async function putOpening(
  page: Page,
  map: TestMap,
  type: "Door" | "Secret door" | "Window",
  place: Place,
): Promise<void> {
  await chooseTool(page, "Doors");
  await press(page, type);
  await clickAt(page, map, place);
  await expectSaid(page, /^Done\. /);
}

export async function putLight(
  page: Page,
  map: TestMap,
  kind: "Candle" | "Torch" | "Lantern" | "Magic light",
  place: Place,
): Promise<void> {
  await chooseTool(page, "Lights");
  await press(page, kind);
  await clickAt(page, map, place);
  await expectSaid(page, /^Light placed\. /);
}

export async function drawZone(page: Page, map: TestMap, from: Place, to: Place): Promise<void> {
  await chooseTool(page, "Indoors");
  await press(page, "Draw it");
  await drag(page, map, beside(from, 0.12), beside(to, -0.12));
  await expectSaid(page, "Zone saved.");
}

export async function fillRoom(page: Page, map: TestMap, inside: Place): Promise<void> {
  await chooseTool(page, "Indoors");
  await press(page, "Fill a room");
  await clickAt(page, map, inside);
  await expectSaid(page, "Zone saved.");
}

/** Selects what is at a place, and deletes it. */
export async function deleteAt(page: Page, map: TestMap, place: Place): Promise<void> {
  await chooseTool(page, "Select");
  await clickAt(page, map, place);
  await press(page, "Delete");
  await expectSaid(page, /^(Deleted|1 wall deleted)\.$/);
}

/** From the top bar, in play too. */
export async function chooseAmbientLight(page: Page, now: string, next: string): Promise<void> {
  await page.getByRole("button", { name: `Light outdoors: ${now}` }).click();
  await page.getByRole("menuitemradio", { name: next }).click();
  await expect(page.getByRole("button", { name: `Light outdoors: ${next}` })).toBeVisible();
  await leaveMap(page);
}

/** In play: a click on a door, or on its place in the wall. */
export async function clickDoor(page: Page, map: TestMap, place: Place): Promise<void> {
  await clickAt(page, map, place);
  await leaveMap(page);
}

export async function revealSecretDoor(page: Page, map: TestMap, place: Place): Promise<void> {
  await clickAt(page, map, place);
  const menu = page.getByRole("menu", { name: "Secret door" });
  await menu.getByRole("menuitem", { name: "Reveal to the players" }).click();
  await expect(menu).toBeHidden();
  await leaveMap(page);
}

export const isBlocked = async (page: Page, name: "Undo" | "Redo"): Promise<boolean> =>
  (await buttonOf(page, name).getAttribute("aria-disabled")) === "true";

/** With the scale tool: the map becomes this number of squares wide, or has the grid of its drawing. */
export async function correctScale(page: Page, squares: number | "as drawn"): Promise<void> {
  await page.getByRole("button", { name: "Scale and grid" }).click();
  const panel = page.getByRole("complementary", { name: "Scale and grid" });
  if (squares === "as drawn") {
    await panel.getByRole("radio", { name: "Found by the program" }).check();
    await expect(panel.getByText("A grid was found in the drawing")).toBeVisible();
  } else {
    await panel.getByRole("radio", { name: "The width of the map in squares" }).check();
    await panel.getByLabel("Squares across the whole map").fill(String(squares));
  }
  await panel.getByRole("button", { name: "Use this grid" }).click();
  await expect(panel).toBeHidden();
  await leaveMap(page);
}
