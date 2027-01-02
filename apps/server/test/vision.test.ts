import { playersScreenResponseSchema, type PlayersView } from "@lucerna/schema";
import { expect, onTestFinished, test } from "vitest";
import { at, PLACES, roomsState } from "../../../packages/table/test/rooms.ts";
import { openDatabase } from "../src/database.ts";
import { loadTableState } from "../src/storage/index.ts";
import { start, temporaryFolder } from "./helpers.ts";
import { PLAYERS_KEY, refOf, storeFiles, storeTable } from "./stored-tables.ts";
import { openGm, openPlayers, type GmWindow, type PlayersWindow } from "./table-fixtures.ts";

/** In the line of the door, in the room of the orc. */
const BEHIND_DOOR = at(5, 2);
const FROZEN = { visionMode: "frozen" };
const PARTY = { visionMode: "party" };
const door = (state: string) => ({ sceneId: "s1", openingId: "o", state });

async function startRooms(state = roomsState()) {
  const dataDir = temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const cookie = storeTable(database, state);
  storeFiles(dataDir);
  const server = await start({ dataDir });
  return { ...server, dataDir, database, cookie, ref: refOf(state) };
}

/** Runs a command that must work, and waits for what it sends to the players. */
const runWith = (gm: GmWindow, screen?: PlayersWindow) => async (type: string, fields: object) => {
  expect(await gm.run(type, fields), type).toMatchObject({ type: "accepted" });
  await screen?.settle();
};

const seenIn = (view: PlayersView | undefined) =>
  view?.stage === "table" ? view.scene?.tokens.map(({ creatureId }) => creatureId) : view?.stage;

/** Which images the players' screen can load. */
async function openImages(port: number) {
  const url = `http://127.0.0.1:${port}/api/players-screens`;
  const origin = `http://127.0.0.1:${port}`;
  const body = JSON.stringify({ key: PLAYERS_KEY });
  const answer = await fetch(url, { method: "POST", headers: { Origin: origin }, body });
  const { id } = playersScreenResponseSchema.parse(await answer.json());
  const Cookie = answer.headers.getSetCookie()[0]?.split(";")[0] ?? "";
  return async () => {
    const found: string[] = [];
    for (const name of ["map-double", "map-2", "look-1", "look-2", "look-3"]) {
      const image = await fetch(`${url}/${id}/images/${name}`, {
        headers: { Origin: origin, Cookie },
      });
      if (image.status === 200) found.push(name);
    }
    return found;
  };
}

type Step = [type: string, fields: object];
/** What the players see happen. */
const PUBLIC: Step[] = [
  ["move_token", { tokenId: "t-ann", position: at(0, 4) }],
  ["add_combatants", { combatants: [{ creatureId: "ann", result: 20 }] }],
  ["start_combat", {}],
  ["next_turn", { from: { round: 1, creatureId: "ann" } }],
  ["move_token", { tokenId: "t-ann", position: PLACES.ann }],
  ["set_vision_mode", { visionMode: "active_only" }],
  ["set_ambient_light", { sceneId: "s1", ambientLight: "twilight" }],
  ["set_curtain", { curtain: { lowered: true } }],
  ["set_curtain", { curtain: { lowered: false } }],
];
const moveOrc = (position: readonly number[]): Step => [
  "move_token",
  { tokenId: "t-orc", position },
];
/** What the GM does in the meantime in the other room: each list is before the step with the same index. */
const SECRET: Step[][] = [
  [
    moveOrc(at(6, 5)),
    ["edit_creature", { creatureId: "orc", changes: { name: "Grom", darkvision: 12, size: 2 } }],
    ["add_marker", { creatureIds: ["orc"], marker: { type: "condition", condition: "prone", visibility: "everyone" } }], // prettier-ignore
  ],
  [
    ["apply_damage", { creatureIds: ["orc"], amount: 3 }],
    ["place_tokens", { sceneId: "s1", tokens: [{ creatureId: "rat", position: at(7, 1), size: 1, hidden: false }] }], // prettier-ignore
  ],
  [["add_combatants", { combatants: [{ creatureId: "orc", result: 10 }] }]],
  [],
  [
    ["set_token_hidden", { tokenId: "t-orc", hidden: true }],
    ["set_token_hidden", { tokenId: "t-orc", hidden: false }],
  ],
  [moveOrc(at(7, 5)), ["remove_token", { tokenId: "t-orc" }]],
  [["edit_creature", { creatureId: "rat", changes: { name: "Grom" } }]],
  [["delete_creature", { creatureId: "orc" }]],
  [],
];

test("two tables that differ only in what nobody sees send the same messages", async () => {
  const texts: string[][] = [];
  for (const isQuiet of [true, false]) {
    const state = roomsState({ names: isQuiet ? ["ann"] : ["ann", "orc", "rat"] });
    // The rat is not on the map yet.
    state.tokens = state.tokens.filter(({ creatureId }) => creatureId !== "rat");
    const { port, cookie } = await startRooms(state);
    const gm = await openGm(port, cookie);
    const screen = await openPlayers(port);
    const run = runWith(gm, screen);
    for (const [index, [type, fields]] of PUBLIC.entries()) {
      for (const step of isQuiet ? [] : (SECRET[index] ?? [])) {
        const before = screen.texts.length;
        await run(...step);
        // Only the answer that shows that there was nothing before it.
        expect(screen.texts, step[0]).toHaveLength(before + 1);
      }
      await run(type, fields);
      if (type === "next_turn" && !isQuiet) {
        // The turn of the orc: for the players it is still that of Ann.
        const count = screen.views().length;
        expect(count).toBe(4);
        await run("next_turn", { from: { round: 1, creatureId: "orc" } });
      }
    }
    texts.push(screen.views().map((view) => JSON.stringify(view)));
  }
  expect(texts[0]).toHaveLength(PUBLIC.length + 1);
  expect(texts[1]).toEqual(texts[0]);
  expect(texts[1]?.join().match(/"(t-)?orc"|"(t-)?rat"|Grom|look-3/)).toBeNull();
});

test("each command sends one view, already with all that follows from it", async () => {
  const { port, cookie } = await startRooms(roomsState({ names: ["ann", "orc"] }));
  const gm = await openGm(port, cookie);
  const screen = await openPlayers(port);
  const images = await openImages(port);
  const run = runWith(gm, screen);
  await run("move_token", { tokenId: "t-orc", position: BEHIND_DOOR });
  expect(screen.views()).toHaveLength(1);
  expect(await images()).toEqual(["map-double", "look-1"]);

  await run("set_door_state", door("open"));
  expect(screen.views().map(seenIn)).toEqual([["ann"], ["ann", "orc"]]);
  expect(await images()).toEqual(["map-double", "look-1", "look-3"]);
  await run("set_door_state", door("closed"));
  const [first, open, closed] = screen.views();
  expect(seenIn(closed)).toEqual(["ann"]);
  expect(await images()).toEqual(["map-double", "look-1"]);
  const explored = (view?: PlayersView) => view?.stage === "table" && view.scene?.exploration;
  expect(explored(open)).not.toEqual(explored(first));
  expect(explored(closed)).toEqual(explored(open));

  await run("add_marker", { creatureIds: ["ann"], marker: { type: "dead", visibility: "everyone" } }); // prettier-ignore
  expect(screen.views()).toHaveLength(4);
});

test("while frozen nothing new is sent or served, and a screen that opens shows the moment before", async () => {
  const { port, cookie } = await startRooms();
  const gm = await openGm(port, cookie);
  const screen = await openPlayers(port);
  const images = await openImages(port);
  const run = runWith(gm, screen);
  await run("set_vision_mode", FROZEN);
  await run("set_token_hidden", { tokenId: "t-bob", hidden: true });
  await run("move_token", { tokenId: "t-ann", position: BEHIND_DOOR });
  await run("show_scene", { sceneId: "s2" });
  await run("prepare_scene", { sceneId: "s1" });
  expect(screen.views().map(seenIn)).toEqual([["ann", "bob", "orc", "rat"], "frozen"]);
  expect(await images()).toEqual(["map-double", "look-1", "look-2", "look-3"]);

  const late = await openPlayers(port);
  await late.settle();
  expect(late.views()).toEqual(screen.views());

  // The curtain works all the same. Raised while frozen it stays on the screen, as it is the last thing shown.
  await run("set_curtain", { curtain: { lowered: true } });
  expect(await images()).toEqual([]);
  await run("set_curtain", { curtain: { lowered: false } });
  expect(screen.views().slice(2).map(seenIn)).toEqual(["curtain", "frozen"]);
  const afterCurtain = await openPlayers(port);
  await afterCurtain.settle();
  expect(afterCurtain.views()).toEqual(screen.views().slice(2));

  await run("show_scene", { sceneId: "s1" });
  await run("set_vision_mode", PARTY);
  expect(seenIn(screen.views().at(-1))).toEqual(["ann", "orc", "rat"]);
});

test("frozen with no players' screen open, one that opens shows the moment before too", async () => {
  const { port, cookie } = await startRooms();
  const gm = await openGm(port, cookie);
  const run = runWith(gm);
  await run("set_vision_mode", FROZEN);
  await run("move_token", { tokenId: "t-orc", position: PLACES.ann });
  await run("edit_creature", { creatureId: "orc", changes: { name: "Grom" } });
  const screen = await openPlayers(port);
  await screen.settle();
  const [before, now] = screen.views();
  expect([seenIn(before), seenIn(now)]).toEqual([["ann", "bob", "orc", "rat"], "frozen"]);
  expect(JSON.stringify(before)).not.toContain("Grom");
  const orc = before?.stage === "table" && before.scene?.tokens.find(({ creatureId }) => creatureId === "orc"); // prettier-ignore
  expect(orc).toMatchObject({ position: PLACES.orc });
});

test("after a restart the players see the same, and a frozen screen says only that", async () => {
  const first = await startRooms(roomsState({ names: ["ann", "orc"] }));
  const gm = await openGm(first.port, first.cookie);
  const screen = await openPlayers(first.port);
  const run = runWith(gm, screen);
  for (const creatureId of ["ann", "orc"]) await run("add_combatants", { combatants: [{ creatureId, result: 9 }] }); // prettier-ignore
  await run("start_combat", {});
  await run("move_token", { tokenId: "t-orc", position: BEHIND_DOOR });
  await run("set_door_state", door("open"));
  await run("set_door_state", door("closed"));
  await run("paint_fog", { sceneId: "s1", action: "reveal", shape: { type: "brush", points: [[700, 500]], radius: 50 } }); // prettier-ignore
  const last = screen.views().at(-1);
  // Explored, revealed and met, though the orc is out of sight.
  expect(last).toMatchObject({ initiative: ["ann", "orc"] });
  expect(seenIn(last)).toEqual(["ann"]);
  await first.close();

  const second = await start({ dataDir: first.dataDir });
  const again = await openPlayers(second.port);
  expect(again.views()).toEqual([last]);
  await runWith(await openGm(second.port, first.cookie))("set_vision_mode", FROZEN);
  await second.close();

  const third = await start({ dataDir: first.dataDir });
  const frozen = await openPlayers(third.port);
  await frozen.settle();
  expect(frozen.views().map(seenIn)).toEqual(["frozen"]);
  expect(await (await openImages(third.port))()).toEqual([]);
  expect(loadTableState(first.database, first.ref).state.session.knownCreatureIds).toEqual(["orc"]);
});

test("a slow screen skips the views that it has no time for, and ends with the last one", async () => {
  const state = roomsState({ names: ["ann"] });
  // In the curtain, so that each view is large.
  state.campaign.tips = Array.from({ length: 800 }, (_, index) => ({
    ...{ id: `tip-${index}`, scope: "general", text: `${index}`.padEnd(2_000, ".") },
  }));
  state.session.curtain = { lowered: true };
  const { port, cookie } = await startRooms(state);
  const gm = await openGm(port, cookie);
  const screen = await openPlayers(port);
  screen.socket.pause();
  const run = runWith(gm);
  for (let index = 0; index < 40; index++) {
    await run("set_players_screen_language", { language: index % 2 ? "en" : "it" });
  }
  await run("set_curtain", { curtain: { lowered: false } });
  await run("set_vision_mode", FROZEN);
  screen.socket.resume();
  await expect.poll(() => seenIn(screen.views().at(-1)), { timeout: 10_000 }).toBe("frozen");
  expect(screen.views().length).toBeLessThan(35);
  // What stays on a frozen screen has arrived too.
  expect(seenIn(screen.views().at(-2))).toEqual(["ann"]);
}, 30_000);
