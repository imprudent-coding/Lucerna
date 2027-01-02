import { expect, type Page } from "@playwright/test";
import {
  brightnessOf,
  expectMap,
  expectPicture,
  pictureOf,
  placesOnWalls,
  type Picture,
} from "./drawing.ts";
import {
  chooseAmbientLight,
  chooseTool,
  clickDoor,
  correctScale,
  deleteAt,
  drawCave,
  drawRoom,
  drawZone,
  fillRoom,
  isBlocked,
  leaveEditor,
  openEditor,
  press,
  putLight,
  putOpening,
  rest,
  revealSecretDoor,
} from "./editor.ts";
import { test, type Screen } from "./fixtures.ts";
import { createMap, type Place, type TestMap } from "./images.ts";
import { idsOfElements, scenesOf } from "./received.ts";
import {
  confirmFoundGrid,
  createAdministrator,
  createCampaign,
  createFirstScene,
  createPlayersLink,
  openPanel,
  showThisScene,
} from "./steps.ts";

const CAMPAIGN = "The lantern road";
const SCENE = "Ferry house";

// The generated house, with two rooms on each side of a corridor.
const WEST = { from: [1, 1], to: [7, 5] } as const;
const EAST = { from: [7, 1], to: [13, 5] } as const;
const CORRIDOR = { from: [1, 5], to: [13, 7] } as const;
const SOUTH_WEST = { from: [1, 7], to: [7, 11] } as const;
const SOUTH_EAST = { from: [7, 7], to: [13, 11] } as const;
const SECRET_DOOR: Place = [7, 2.5];
const ROOM_DOOR: Place = [7, 8.5];
/** In the next room, in front of each door and away from what is drawn on it. */
const BEHIND_ROOM_DOOR = [[8.3, 8.2], [9.3, 8.8]] as const; // prettier-ignore
const BEHIND_SECRET_DOOR = [[8.3, 2.2], [9.3, 2.8]] as const; // prettier-ignore
/** In the same room as the first, where no light comes from the door. */
const CORNER = [[7.4, 10], [8, 10.6]] as const; // prettier-ignore
const YARD = [[14, 4], [15, 8]] as const; // prettier-ignore
/** A difference that anyone sees, in levels. */
const CLEAR = 12;

test("the GM draws a house and a cave, opens a door and the light goes through", async ({
  server,
  gm,
  players,
}) => {
  const map = await createMap(SCENE, 1, { columns: 24, rows: 12, wallSegments: 44 });
  const cave = caveOf(map);
  /** The map after each change, as the editor draws it. */
  const pictures: Picture[] = [];
  const change = async (run: () => Promise<void>) => {
    await run();
    await rest(gm.page);
    pictures.push(await pictureOf(gm.page, map, pictures.at(-1)));
  };
  const last = () => pictures.at(-1) ?? fail("There is no picture");

  await test.step("the players see nothing, as no character is on the map", async () => {
    await createAdministrator(gm.page, server);
    await createCampaign(gm.page, CAMPAIGN);
    await createFirstScene(gm.page, map);
    await confirmFoundGrid(gm.page, map);
    await openPanel(gm.page, "Players");
    await players.page.goto(await createPlayersLink(gm.page));
    await showThisScene(gm.page);
    await expectMap(gm.page, map);
    await expectViews(players, 1);
    await expect(players.page.getByText("Loading the map…")).toHaveCount(0);
  });
  const seen = await pictureOf(players.page, map);
  expect(brightnessOf(seen, map, [1, 1], [23, 11]), "the map of the players").toBe(0);

  await test.step("a house and a cave", async () => {
    await openEditor(gm.page);
    pictures.push(await pictureOf(gm.page, map));
    for (const { from, to } of [WEST, EAST, CORRIDOR, SOUTH_WEST, SOUTH_EAST]) {
      await change(() => drawRoom(gm.page, map, from, to));
    }
    await change(() => drawCave(gm.page, map, cave));
    expectWallsOnDrawing(last(), map);
  });

  await test.step("doors, a secret door and a window", async () => {
    const put = (type: Parameters<typeof putOpening>[2], place: Place) =>
      change(() => putOpening(gm.page, map, type, place));
    await put("Door", [2.5, 5]);
    await put("Door", [13, 5.5]);
    await expectViews(players, 1 + 5 + 1 + 2);
    await put("Secret door", SECRET_DOOR);
    await put("Window", [3.5, 1]);
    await put("Door", ROOM_DOOR);
    // None for the secret door: even a message without news would tell that the GM did something.
    await expectViews(players, 9 + 2);
  });

  await test.step("the indoor zones are dark by day", async () => {
    const before = last();
    await change(() => drawZone(gm.page, map, WEST.from, SOUTH_EAST.to));
    await change(() => fillRoom(gm.page, map, centerOf(cave)));
    const house = [[9, 2], [12, 4]] as const; // prettier-ignore
    expect(difference(before, last(), map, house), "the house").toBeLessThan(-CLEAR);
    expect(difference(before, last(), map, aroundCenterOf(cave)), "the cave").toBeLessThan(-CLEAR);
    expect(difference(before, last(), map, YARD), "the yard").toBe(0);
  });

  await test.step("the lights brighten the rooms where they are", async () => {
    const before = last();
    await change(() => putLight(gm.page, map, "Torch", [4.5, 2.5]));
    await change(() => putLight(gm.page, map, "Torch", [5.5, 8.5]));
    await change(() => putLight(gm.page, map, "Magic light", centerOf(cave)));
    const lit = [[4, 8], [5, 9]] as const; // prettier-ignore
    expect(difference(before, last(), map, lit), "the room").toBeGreaterThan(CLEAR);
    expect(difference(before, last(), map, aroundCenterOf(cave)), "the cave").toBeGreaterThan(CLEAR); // prettier-ignore
    for (const area of [BEHIND_ROOM_DOOR, BEHIND_SECRET_DOOR, YARD]) {
      expect(difference(before, last(), map, area), "what the walls shut out").toBe(0);
    }
  });

  await test.step("night", async () => {
    const before = last();
    await change(() => chooseAmbientLight(gm.page, "Day", "Night"));
    expect(difference(before, last(), map, YARD), "the yard").toBeLessThan(-CLEAR);
    expect(difference(before, last(), map, BEHIND_ROOM_DOOR), "a dark room").toBe(0);
  });

  await test.step("undo takes back every step and redo does them again", async () => {
    for (const [index, picture] of [...pictures.entries()].reverse().slice(1)) {
      await undoOrRedo(gm.page, "Undo");
      await expectPicture(gm.page, map, picture, `the map after ${index} changes`);
    }
    expect(await isBlocked(gm.page, "Undo"), "nothing is left to undo").toBe(true);
    for (const [index, picture] of [...pictures.entries()].slice(1)) {
      await undoOrRedo(gm.page, "Redo");
      await expectPicture(gm.page, map, picture, `the map with ${index} changes again`);
    }
    expect(await isBlocked(gm.page, "Redo"), "nothing is left to redo").toBe(true);
    // One for each change, both ways, but for the secret door.
    const visible = pictures.length - 2;
    await expectViews(players, 1 + 3 * visible);
  });

  await test.step("undo puts back a deleted door, and the deleted walls with their openings", async () => {
    const whole = last();
    const before = scenesOf(players.received);
    const openingsNow = () => scenesOf(players.received).at(-1)?.openings.length;
    const deleteAndUndo = async (place: Place, visibleOpenings: number) => {
      const count = scenesOf(players.received).length;
      await deleteAt(gm.page, map, place);
      await rest(gm.page);
      await pictureOf(gm.page, map, whole);
      await expectViews(players, count + 1);
      expect(openingsNow()).toBe((before.at(-1)?.openings.length ?? 0) - visibleOpenings);
      await undoOrRedo(gm.page, "Undo");
      // What comes back is selected again, until another tool is chosen.
      await chooseTool(gm.page, "Room");
      await rest(gm.page);
      await expectPicture(gm.page, map, whole, "the map with what was deleted");
      await expectViews(players, count + 2);
      expect(scenesOf(players.received).at(-1)).toEqual(before.at(-1));
    };
    await deleteAndUndo([2.5, 5], 1);
    await deleteAndUndo([5.5, 1], 1);
    // With the secret door, which the players did not have.
    await deleteAndUndo([7, 4.2], 0);
    expect(openingsNow()).toBe(4);
  });

  const closed =
    await test.step("a door opened in play lets the light into the next room", async () => {
      await leaveEditor(gm.page);
      const closed = await pictureOf(gm.page, map);
      await clickDoor(gm.page, map, [7, 8.3]);
      const open = await pictureOf(gm.page, map, closed);
      expect(difference(closed, open, map, BEHIND_ROOM_DOOR), "the light").toBeGreaterThan(CLEAR);
      expect(difference(closed, open, map, CORNER), "beside the door").toBe(0);
      // Another point of the door, or it could be taken for a double click.
      await clickDoor(gm.page, map, [7, 8.7]);
      await expectPicture(gm.page, map, closed, "the map with the door closed again");
      return closed;
    });

  await test.step("the walls stay on the drawing when the scale is corrected", async () => {
    await correctScale(gm.page, 15);
    await expect(gm.page.getByText(/^Grid saved: 15 × /)).toBeVisible();
    const larger = await pictureOf(gm.page, map, closed);
    // The reach of a light is in squares.
    expect(difference(closed, larger, map, [[1.3, 9], [2, 10]]), "the torch").toBeGreaterThan(1); // prettier-ignore
    await openEditor(gm.page);
    expectWallsOnDrawing(await pictureOf(gm.page, map), map);
    await leaveEditor(gm.page);
    await correctScale(gm.page, "as drawn");
    await expectPicture(gm.page, map, closed, "the map with the first scale");
  });

  await test.step("everything is there after loading the pages again", async () => {
    await gm.page.reload();
    await expectPicture(gm.page, map, closed, "the map of the GM");
    await players.page.reload();
    await expectPicture(players.page, map, seen, "the map of the players");
  });

  const ids = idsOfElements(gm.received);
  const expectNothingSecret = async () => {
    // Walls, doors, windows, lights and zones have other ids for the players.
    expect(ids.length).toBeGreaterThanOrEqual(pictures.length - 2);
    const secrets = [...ids, CAMPAIGN, SCENE];
    expect(await players.received.find(secrets)).toEqual([]);
    const page = await players.page.content();
    expect([...secrets, "ecret"].filter((text) => page.includes(text))).toEqual([]);
    expect(players.received.messages().filter((message) => /secret/i.test(JSON.stringify(message)))).toEqual([]); // prettier-ignore
  };

  await test.step("until now the players received a wall in the place of the secret door", async () => {
    await expectNothingSecret();
    const scenes = scenesOf(players.received);
    expect(scenes.filter((scene) => hasOpeningAt(scene, map, SECRET_DOOR))).toEqual([]);
    const { walls, openings } = scenes.at(-1) ?? fail("The players have no scene");
    expect(openings.map(({ type }) => type).sort()).toEqual(["door", "door", "door", "window"]);
    const [x, top, bottom] = [inPixels(map, 7), inPixels(map, 1), inPixels(map, 5)];
    const whole = walls.filter(({ points: [a, b] }) =>
      [a, b].every((point) => Math.abs(point[0] - x) < 1) &&
      Math.min(a[1], b[1]) < top + 1 && Math.max(a[1], b[1]) > bottom - 1); // prettier-ignore
    expect(whole).toHaveLength(1);
  });

  await test.step("the GM reveals the secret door, and only then the players have it", async () => {
    const told = players.received.next("view");
    await revealSecretDoor(gm.page, map, SECRET_DOOR);
    await told;
    const [before, after] = scenesOf(players.received).slice(-2);
    expect(after?.openings).toHaveLength((before?.openings.length ?? 0) + 1);
    expect(after && hasOpeningAt(after, map, SECRET_DOOR)).toBe(true);
    const revealed = await pictureOf(gm.page, map, closed);
    await clickDoor(gm.page, map, SECRET_DOOR);
    const open = await pictureOf(gm.page, map, revealed);
    expect(difference(revealed, open, map, BEHIND_SECRET_DOOR), "the light").toBeGreaterThan(CLEAR);
    await expectNothingSecret();
    // Still without any character.
    await expectPicture(players.page, map, seen, "the map of the players");
  });
});

/** Of the drawing, without what is repeated at its end. */
function caveOf({ walls }: TestMap): readonly Place[] {
  const outline = walls.find((points) => points.length > 8) ?? fail("The map has no cave");
  return outline;
}

function centerOf(points: readonly Place[]): Place {
  const middle = (axis: 0 | 1) => {
    const values = points.map((point) => point[axis]);
    return Math.floor((Math.min(...values) + Math.max(...values)) / 2) + 0.5;
  };
  return [middle(0), middle(1)];
}

/** Beside the light, which is drawn by the editor too. */
function aroundCenterOf(points: readonly Place[]): readonly [Place, Place] {
  const [x, y] = centerOf(points);
  return [[x + 0.7, y - 0.5], [x + 1.5, y + 0.5]]; // prettier-ignore
}

/** How much brighter an area of the map became, in levels. Negative if darker. */
const difference = (before: Picture, after: Picture, map: TestMap, area: readonly [Place, Place]) =>
  brightnessOf(after, map, ...area) - brightnessOf(before, map, ...area);

/** The editor draws a wall in the middle of every wall of the drawing, and none beside. */
function expectWallsOnDrawing(picture: Picture, map: TestMap): void {
  const places = map.walls.flatMap((points) =>
    points.slice(1).map(([x, y], i): Place => {
      const [fromX, fromY] = points[i] ?? [x, y];
      // Away from the corners, which have a handle, and from the doors of this test.
      return [x + (fromX - x) * 0.35, y + (fromY - y) * 0.35];
    }),
  );
  expect(placesOnWalls(picture, map, places)).toEqual(places);
  const beside = places.map(([x, y]): Place => [x + 0.3, y + 0.3]);
  expect(placesOnWalls(picture, map, beside).length).toBeLessThan(places.length / 4);
}

async function undoOrRedo(page: Page, name: "Undo" | "Redo"): Promise<void> {
  expect(await isBlocked(page, name), `${name} is possible`).toBe(false);
  await press(page, name);
}

/** Waits for the last one. More of them fail the test too. */
async function expectViews({ received }: Screen, count: number): Promise<void> {
  await expect.poll(() => scenesOf(received).length, "views with the scene").toBe(count);
}

type SceneView = ReturnType<typeof scenesOf>[number];

const inPixels = (map: TestMap, squares: number) => map.border + squares * map.squareSize;

function hasOpeningAt({ openings }: SceneView, map: TestMap, [x, y]: Place): boolean {
  return openings.some(({ from, to }) => {
    const middle = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] as const;
    return Math.hypot(middle[0] - inPixels(map, x), middle[1] - inPixels(map, y)) < map.squareSize / 2; // prettier-ignore
  });
}

function fail(why: string): never {
  throw new Error(why);
}
