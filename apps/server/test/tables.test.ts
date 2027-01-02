import {
  commandSchema,
  playersServerMessageSchema,
  SESSION_ENDED,
  TABLE_CLOSED,
  type CommandType,
  type PlayersView,
} from "@lucerna/schema";
import { playersView } from "@lucerna/table";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { SECRET } from "../../../packages/table/test/fixtures.ts";
import { makeRandom, randomFields } from "../../../packages/table/test/random-commands.ts";
import { openDatabase, type Database } from "../src/database.ts";
import { log } from "../src/log.ts";
import {
  createCampaign,
  createLogin,
  endLogin,
  loadTableState,
  saveChanges,
} from "../src/storage/index.ts";
import { get, openReady } from "./helpers.ts";
import { campaign, dump, session } from "./storage-fixtures.ts";
import { openGm, openPlayers, startWithTables } from "./table-fixtures.ts";

const rejected = (code: string, params: object = {}) => ({
  type: "rejected",
  error: { code, params },
});
const types = commandSchema.options.map(({ shape }) => shape.type.value);

/** Hides the lines that a test causes on purpose, and returns them. */
function captureErrors(): string[] {
  const lines: string[] = [];
  const write = vi.spyOn(process.stderr, "write").mockImplementation((line) => {
    lines.push(String(line));
    return true;
  });
  onTestFinished(() => write.mockRestore());
  return lines;
}

/** Calls the API like the page. */
const call = (port: number, method: string, target: string, cookie: string, body?: object) =>
  fetch(`http://127.0.0.1:${port}/api${target}`, {
    method,
    headers: { Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
    ...(body && { body: JSON.stringify(body) }),
  });

// Opening

test("the owner receives the whole table with its revision", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const gm = await openGm(port, cookie);
  const { state, revision } = loadTableState(database, ada);
  expect(gm.revision).toBe(revision);
  expect(gm.state).toEqual(state);
});

test("a campaign of someone else is closed like a missing one", async () => {
  const { port, database, cookie, bobCookie } = await startWithTables();
  // One is in memory and the other is not.
  await openGm(port, bobCookie, "bob-c1");
  const texts = [];
  for (const campaignId of ["bob-c1", "missing"]) {
    const client = await openReady(port, { cookie });
    client.socket.send(JSON.stringify({ type: "open_table", campaignId }));
    expect(await client.closed).toBe(TABLE_CLOSED);
    texts.push(client.texts);
  }
  expect(texts[0]).toHaveLength(1);
  expect(texts[1]).toEqual(texts[0]);

  // Who no longer runs campaigns does not open the old ones.
  database.exec("UPDATE users SET data = json_set(data, '$.role', 'player') WHERE id = 'u1'");
  const player = await openReady(port, { cookie });
  player.socket.send(JSON.stringify({ type: "open_table", campaignId: "c1" }));
  expect(await player.closed).toBe(TABLE_CLOSED);
});

test("a table that cannot be read is closed with an error", async () => {
  const { port, database, cookie } = await startWithTables();
  database.exec("UPDATE scenes SET data = json_remove(data, '$.name') WHERE id = 's2'");
  const errors = captureErrors();
  const client = await openReady(port, { cookie });
  client.socket.send(JSON.stringify({ type: "open_table", campaignId: "c1" }));
  expect(await client.closed).toBe(TABLE_CLOSED);
  const error = { code: "internal_error", params: {} };
  expect(client.received.slice(1)).toEqual([{ type: "error", error }]);
  expect(errors.join()).not.toContain(SECRET);
});

test("a table leaves the memory with its last screen", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const first = await openGm(port, cookie);
  const second = await openGm(port, cookie);
  // Another program changes the database, without telling the server.
  const change = (armorClass: number) => {
    const { revision, state } = loadTableState(database, ada);
    const creatures = state.creatures.map((creature) => ({ ...creature, armorClass }));
    saveChanges(database, ada, revision, { creatures });
  };
  change(3);
  first.socket.close();
  await first.closed;
  const third = await openGm(port, cookie);
  expect(third.state).toEqual(second.state);
  for (const { socket } of [second, third]) socket.close();
  await Promise.all([second.closed, third.closed]);
  await vi.waitFor(async () => {
    expect((await openGm(port, cookie)).state.creatures[0]?.armorClass).toBe(3);
  });
});

// Commands

test("a command is saved, then sent to every window, and answered to its sender", async () => {
  const { port, database, cookie, bobCookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const other = await openGm(port, bobCookie, "bob-c1");
  const answer = await first.run("duplicate_creature", { creatureId: "hero" });
  const copy = first.state.creatures.at(-1);
  expect(copy).toMatchObject({ name: "Mira 2" });
  expect(answer).toEqual({
    type: "accepted",
    requestId: expect.any(String) as string,
    createdIds: [copy?.id],
  });
  await second.settle();
  await other.settle();
  const kinds = (received: unknown[]) => received.map((message) => (message as { type: string }).type); // prettier-ignore
  expect(kinds(first.received)).toEqual(["welcome", "state", "changes", "accepted"]);
  expect(kinds(second.received)).toEqual(["welcome", "state", "changes", "rejected"]);
  expect(kinds(other.received)).toEqual(["welcome", "state", "rejected"]);
  expect(second.texts[2]).toBe(first.texts[2]);
  const stored = loadTableState(database, ada);
  for (const window of [first, second]) {
    expect(window).toMatchObject({ revision: stored.revision, state: stored.state });
  }
});

test("a refused command reaches only its sender, and changes nothing", async () => {
  const { port, database, cookie } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const players = await openPlayers(port);
  const before = dump(database);
  const state = structuredClone(first.state);
  expect(await first.run("move_token", { tokenId: "missing", position: [1, 1] })).toMatchObject(
    rejected("not_found", { of: "token", id: "missing" }),
  );
  expect(await first.run("move_token", { tokenId: "t-hero", position: [1, "1"] })).toMatchObject({
    error: { code: "invalid_message" },
  });
  first.socket.send("{not json");
  first.socket.send(Buffer.from(JSON.stringify({ type: "next_turn", requestId: "r" })));
  await first.settle();
  expect(first.received.slice(-3, -1)).toMatchObject([
    { type: "error", error: { code: "invalid_message" } },
    { type: "error", error: { code: "invalid_message" } },
  ]);
  await second.settle();
  await players.settle();
  expect(second.received).toHaveLength(3);
  expect(players.views()).toHaveLength(1);
  expect(dump(database)).toEqual(before);
  expect((await openGm(port, cookie)).state).toEqual(state);
});

test("a command that changes nothing is accepted without a new revision", async () => {
  const { port, database, cookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const before = dump(database);
  expect(await gm.run("set_token_hidden", { tokenId: "t-hero", hidden: false })).toMatchObject({
    type: "accepted",
    createdIds: [],
  });
  expect(gm.received).toHaveLength(3);
  expect(dump(database)).toEqual(before);
});

test("the steps of two windows that move the same token at once all count", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  await first.run("move_token", { tokenId: "t-hero", position: [35, 45] });
  const step = (columns: number, rows: number) => ({ sceneId: "s1", tokenIds: ["t-hero"], columns, rows }); // prettier-ignore
  const answers = await Promise.all([
    ...Array.from({ length: 6 }, () => first.run("step_tokens", step(1, 0))),
    ...Array.from({ length: 4 }, () => second.run("step_tokens", step(0, 1))),
  ]);
  expect(answers.every(({ type }) => type === "accepted")).toBe(true);
  await first.settle();
  await second.settle();
  const stored = loadTableState(database, ada);
  expect(stored.state.tokens[0]?.position).toEqual([335, 245]);
  for (const { revision, state } of [first, second]) expect({ revision, state }).toEqual(stored);
});

test("20 quick moves while another window edits leave both as the database", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const moves = Array.from({ length: 20 }, (_, index) =>
    first.run("move_token", { tokenId: "t-hero", position: [index, 2 * index] }),
  );
  const edits = Array.from({ length: 20 }, (_, index) =>
    second.run("edit_creature", { creatureId: "hero", changes: { armorClass: index } }),
  );
  const answers = await Promise.all([...moves, ...edits]);
  expect(answers.filter(({ type }) => type === "accepted")).toHaveLength(40);
  await first.settle();
  await second.settle();
  const stored = loadTableState(database, ada);
  expect(stored.revision).toBe(41);
  expect(stored.state.tokens[0]?.position).toEqual([19, 38]);
  expect(stored.state.creatures[0]?.armorClass).toBe(19);
  for (const { revision, state } of [first, second]) expect({ revision, state }).toEqual(stored);
});

test("two windows that place the same creature at once make one token", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const windows = [await openGm(port, cookie), await openGm(port, cookie)];
  const place = (creatureId: string) => ({ creatureId, position: [9, 9], size: 1, hidden: true });
  const answers = await Promise.all([
    windows[0]?.run("place_tokens", { sceneId: "s2", tokens: [place("guard")] }),
    windows[1]?.run("place_tokens", { sceneId: "s2", tokens: [place("boss"), place("guard")] }),
  ]);
  expect(answers.filter((answer) => answer?.type === "accepted")).toHaveLength(1);
  expect(answers.find((answer) => answer?.type !== "accepted")).toMatchObject(
    rejected("already_placed", { creatureId: "guard" }),
  );
  const { tokens } = loadTableState(database, ada).state;
  const guards = tokens.filter((token) => token.sceneId === "s2" && token.creatureId === "guard");
  expect(guards).toHaveLength(1);
});

test("a window that asks for the state receives it, and only that one", async () => {
  const { port, cookie } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  await first.run("move_token", { tokenId: "t-hero", position: [5, 6] });
  first.socket.send(JSON.stringify({ type: "get_state" }));
  await first.settle();
  await second.settle();
  const last = first.received.at(-2);
  expect(last).toEqual({ type: "state", revision: first.revision, state: first.state });
  expect(second.received).toHaveLength(4);
});

test("the largest commands fit in a message", async () => {
  const { port, cookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const long = "龍".repeat(20_000);
  const notes = { creatureId: "hero", changes: { gmNotes: long } };
  expect(await gm.run("edit_creature", notes)).toMatchObject({ type: "accepted" });
  for (let group = 0; group < 5; group++) {
    await gm.run("create_monsters_from_template", { templateId: "mt1", count: 100 });
  }
  const tokens = gm.state.creatures.slice(-500).map(({ id }) => ({
    creatureId: id,
    position: [123.45678901234567, 234.56789012345678],
    size: 1.3333333333333333,
    hidden: false,
  }));
  const placed = await gm.run("place_tokens", { sceneId: "s2", tokens });
  expect(placed).toMatchObject({ type: "accepted" });
  const moves = gm.state.tokens.slice(-500).map(({ id }) => ({ tokenId: id, position: [1.2345678901234567, 2.345678901234567] })); // prettier-ignore
  expect(await gm.run("move_tokens", { moves })).toMatchObject({ type: "accepted" });
  const tokenIds = moves.map(({ tokenId }) => tokenId);
  expect(await gm.run("set_tokens_hidden", { tokenIds, hidden: true })).toMatchObject({ type: "accepted" }); // prettier-ignore
});

// Failures

test("when saving fails nothing changes, and the next command works", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const players = await openPlayers(port);
  const errors = captureErrors();
  const move = (x: number) => first.run("move_token", { tokenId: "t-hero", position: [x, 1] });
  // As a disk that fails in the middle of the transaction, after the token is written.
  database.exec(`CREATE TRIGGER fail BEFORE UPDATE OF revision ON campaigns
    BEGIN SELECT RAISE(ABORT, 'the disk failed'); END`);
  const before = dump(database);
  expect(await move(7)).toMatchObject(rejected("internal_error"));
  expect(dump(database)).toEqual(before);
  expect(errors).toHaveLength(1);
  database.exec("DROP TRIGGER fail");
  expect(await move(8)).toMatchObject({ type: "accepted" });
  await second.settle();
  await players.settle();
  const stored = loadTableState(database, ada);
  for (const { revision, state } of [first, second]) expect({ revision, state }).toEqual(stored);
  expect(second.received.filter((message) => (message as { type: string }).type === "changes")).toHaveLength(1); // prettier-ignore
  expect(players.views()).toHaveLength(2);
});

test("a full disk refuses a command whole, and the next one works", async () => {
  const { port, database, cookie, ada, dataDir } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  captureErrors();
  // The connection of the server, as the limit is not in the file.
  const prepare = vi.spyOn(Object.getPrototypeOf(database) as Database, "prepare");
  await first.run("move_token", { tokenId: "t-hero", position: [7, 7] });
  const connection = prepare.mock.contexts[0] as Database;
  prepare.mockRestore();
  const pages = Number(connection.pragma("page_count", { simple: true }));
  connection.pragma(`max_page_count = ${pages}`);
  const before = dump(database);
  // Too much for the pages that are left. The creatures before the one that fails are not saved either.
  const copy = { creatureId: "hero", changes: { gmNotes: "x".repeat(10_000) } };
  let answer = await first.run("edit_creature", copy);
  let last = before;
  for (let i = 0; i < 100 && answer.type === "accepted"; i++) {
    last = dump(database);
    answer = await first.run("create_monsters_from_template", { templateId: "mt1", count: 20 });
  }
  expect(answer).toMatchObject(rejected("disk_full"));
  expect(JSON.stringify(answer)).not.toContain(dataDir);
  expect(dump(database)).toEqual(last);
  connection.pragma("max_page_count = 1000000");
  expect(await first.run("duplicate_creature", { creatureId: "hero" })).toMatchObject({
    type: "accepted",
  });
  await second.settle();
  const stored = loadTableState(database, ada);
  for (const { revision, state } of [first, second]) expect({ revision, state }).toEqual(stored);
});

test("commands wait for a locked database while the server answers the others", async () => {
  const { port, database, cookie } = await startWithTables();
  const [gm, other] = [await openGm(port, cookie), await openGm(port, cookie)];
  database.exec("BEGIN IMMEDIATE");
  const answered = vi.fn();
  const moves = [1, 2, 3, 4].map((x) => {
    const move = gm.run("move_token", { tokenId: "t-hero", position: [x, 7] });
    void move.then(answered);
    return move;
  });
  for (let i = 0; i < 20; i++) {
    expect((await get(port, "/health")).status).toBe(200);
    await other.settle();
  }
  expect(answered).not.toHaveBeenCalled();
  database.exec("ROLLBACK");
  for (const answer of await Promise.all(moves)) expect(answer.type).toBe("accepted");
  await other.settle();
  expect(other.state.tokens[0]?.position).toEqual([4, 7]);
  expect(other.revision).toBe(gm.revision);
});

test("a database locked for too long refuses the commands, all together", async () => {
  const { port, database, cookie } = await startWithTables({ limits: { busyTimeoutMs: 300 } });
  const gm = await openGm(port, cookie);
  const errors = captureErrors();
  database.exec("BEGIN IMMEDIATE");
  const move = { tokenId: "t-hero", position: [7, 7] };
  const answers = await Promise.all([1, 2, 3, 4].map(() => gm.run("move_token", move)));
  for (const answer of answers) expect(answer).toMatchObject(rejected("internal_error"));
  expect(errors).toHaveLength(4);
  // Each one waits again, if it does not come right behind the others.
  const late = gm.run("move_token", move);
  await new Promise((resolve) => setTimeout(resolve, 50));
  database.exec("ROLLBACK");
  expect(await late).toMatchObject({ type: "accepted" });
});

test("changes saved by another program are never overwritten, and reach every window", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const players = await openPlayers(port);
  captureErrors();
  const { revision, state } = loadTableState(database, ada);
  const creatures = state.creatures.map((creature) => ({ ...creature, name: "Changed" }));
  saveChanges(database, ada, revision, { creatures });
  const edit = { creatureId: "hero", changes: { armorClass: 1 } };
  expect(await first.run("edit_creature", edit)).toMatchObject(rejected("internal_error"));
  await second.settle();
  await players.settle();
  for (const window of [first, second]) {
    expect(window.revision).toBe(revision + 1);
    expect(window.state.creatures[0]).toMatchObject({ name: "Changed", armorClass: 15 });
  }
  expect(players.texts.at(-2)).toContain("Changed");
  expect(await first.run("edit_creature", edit)).toMatchObject({ type: "accepted" });
});

test("a table that cannot be read after a failure is closed, and can be opened later", async () => {
  const { port, database, cookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const players = await openPlayers(port);
  captureErrors();
  database.exec("ALTER TABLE tokens RENAME TO away");
  const answer = gm.run("move_token", { tokenId: "t-hero", position: [7, 7] });
  await expect(answer).rejects.toThrow("Closed: 1011");
  expect(await players.closed).toBe(1011);
  const again = await openReady(port, { cookie });
  again.socket.send(JSON.stringify({ type: "open_table", campaignId: "c1" }));
  expect(await again.closed).toBe(1011);
  database.exec("ALTER TABLE away RENAME TO tokens");
  await openGm(port, cookie);
});

// Changes from elsewhere

test("a new name reaches the windows, and the players receive nothing", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const gm = await openGm(port, cookie);
  const players = await openPlayers(port);
  const answer = await call(port, "PATCH", "/campaigns/c1", cookie, { name: "New name" });
  expect(answer.status).toBe(200);
  await gm.settle();
  await players.settle();
  expect(gm.state.campaign.name).toBe("New name");
  expect({ revision: gm.revision, state: gm.state }).toEqual(loadTableState(database, ada));
  expect(players.views()).toHaveLength(1);
  const move = { tokenId: "t-hero", position: [7, 7] };
  expect(await gm.run("move_token", move)).toMatchObject({ type: "accepted" });
});

test("deleting a campaign closes its screens, and general tips leave the other tables", async () => {
  const { port, database, cookie, bobCookie, ada } = await startWithTables();
  const second = { ...ada, campaignId: "second" };
  const tip = { id: "g", scope: "general" as const, text: "Rest well." };
  createCampaign(database, { ...campaign(second), tips: [tip] }, session("second"));
  const gm = await openGm(port, cookie);
  const other = await openGm(port, cookie, "second");
  const bob = await openGm(port, bobCookie, "bob-c1");
  expect(gm.state.otherGeneralTips).toEqual([tip]);
  expect((await call(port, "DELETE", "/campaigns/second", cookie)).status).toBe(204);
  expect(await other.closed).toBe(TABLE_CLOSED);
  await gm.settle();
  expect(gm.state.otherGeneralTips).toEqual([]);
  expect(await gm.run("show_scene", { sceneId: "s2" })).toMatchObject({ type: "accepted" });

  const players = await openPlayers(port);
  expect((await call(port, "DELETE", "/campaigns/c1", cookie)).status).toBe(204);
  expect(await gm.closed).toBe(TABLE_CLOSED);
  expect(await players.closed).toBe(TABLE_CLOSED);
  expect(players.received).toHaveLength(2);
  await bob.settle();
  expect(bob.received).toHaveLength(3);
});

test("a session that ended or expired runs no command", async () => {
  const { port, database, cookie } = await startWithTables({ limits: { heartbeatMs: 60_000 } });
  const moves = () => JSON.stringify(database.prepare("SELECT data FROM tokens").all());
  const before = moves();
  const command = { type: "move_token", requestId: "r", tokenId: "t-hero", position: [7, 7] };

  const first = await openGm(port, cookie);
  const ended = call(port, "POST", "/logout", cookie);
  await first.closed.then((code) => expect(code).toBe(SESSION_ENDED));
  first.socket.send(JSON.stringify(command), () => {});
  await ended;

  const token = createLogin(database, "u1");
  database.prepare("UPDATE logins SET expires_at = ? WHERE user_id = 'u1'").run(Date.now() + 300);
  const second = await openGm(port, `lucerna_session=${token}`);
  await new Promise((resolve) => setTimeout(resolve, 350));
  second.socket.send(JSON.stringify(command));
  expect(await second.closed).toBe(SESSION_ENDED);
  expect(moves()).toBe(before);
  endLogin(database, token);
});

// Ownership and roles

const bobScene = { sceneId: "bob-s1" };
const bobLook = { name: "Look", imageId: "bob-look-1" };
const written = { name: "N", armorClass: 1, speed: 6, maxHitPoints: 1, appearances: [bobLook] };
const owner = { kind: "creature", id: "bob-hero" };
const missing = (of: string, id: string) => rejected("not_found", { of, id });
const notYet = rejected("not_applicable", { reason: "not_supported" });
const noReference = { type: "accepted", createdIds: [] };

/**
 * Each command with something of Bob's campaign, sent by Ada from her own, and its answer. A command
 * without an entry does not compile.
 */
const CROSSED: Record<CommandType, [fields: object, answer: object]> = {
  create_scene: [{ name: "N", imageId: "bob-map-1", grid: { size: 50, offsetX: 0, offsetY: 0 } }, missing("file", "bob-map-1")], // prettier-ignore
  rename_scene: [{ ...bobScene, name: "N" }, missing("scene", "bob-s1")],
  delete_scene: [bobScene, missing("scene", "bob-s1")],
  reorder_scenes: [{ sceneIds: ["s1", "s2", "bob-s1"] }, missing("scene", "bob-s1")],
  set_grid: [{ ...bobScene, grid: { size: 9, offsetX: 0, offsetY: 0 } }, missing("scene", "bob-s1")], // prettier-ignore
  set_scene_image: [{ sceneId: "s2", imageId: "bob-map-2" }, missing("file", "bob-map-2")],
  create_creature: [{ kind: "monster", ...written }, missing("file", "bob-look-1")],
  edit_creature: [{ creatureId: "bob-hero", changes: { speed: 1 } }, missing("creature", "bob-hero")], // prettier-ignore
  duplicate_creature: [{ creatureId: "bob-hero" }, missing("creature", "bob-hero")],
  delete_creature: [{ creatureId: "bob-hero" }, missing("creature", "bob-hero")],
  create_monster_template: [written, missing("file", "bob-look-1")],
  edit_monster_template: [{ templateId: "bob-mt1", changes: { speed: 1 } }, missing("monster_template", "bob-mt1")], // prettier-ignore
  duplicate_monster_template: [{ templateId: "bob-mt1" }, missing("monster_template", "bob-mt1")],
  delete_monster_template: [{ templateId: "bob-mt1" }, missing("monster_template", "bob-mt1")],
  create_monsters_from_template: [{ templateId: "bob-mt1", count: 1 }, missing("monster_template", "bob-mt1")], // prettier-ignore
  add_appearance: [{ owner, appearance: bobLook }, missing("creature", "bob-hero")],
  edit_appearance: [{ owner, appearanceId: "a1", changes: { name: "N" } }, missing("creature", "bob-hero")], // prettier-ignore
  remove_appearance: [{ owner, appearanceId: "a1" }, missing("creature", "bob-hero")],
  place_tokens: [{ sceneId: "s1", tokens: [{ creatureId: "bob-hero", position: [1, 1], size: 1, hidden: false }] }, missing("creature", "bob-hero")], // prettier-ignore
  move_tokens: [{ moves: [{ tokenId: "t-hero", position: [1, 1] }, { tokenId: "bob-t-hero", position: [1, 1] }] }, missing("token", "bob-t-hero")], // prettier-ignore
  step_tokens: [
    { sceneId: "s1", tokenIds: ["t-hero", "bob-t-hero"], columns: 1, rows: 0 },
    missing("token", "bob-t-hero"),
  ],
  set_token_size: [{ tokenId: "bob-t-hero", size: 2 }, missing("token", "bob-t-hero")],
  remove_token: [{ tokenId: "bob-t-hero" }, missing("token", "bob-t-hero")],
  set_framing: [{ ...bobScene, area: null }, missing("scene", "bob-s1")],
  show_scene: [bobScene, missing("scene", "bob-s1")],
  move_token: [{ tokenId: "bob-t-hero", position: [1, 1] }, missing("token", "bob-t-hero")],
  set_token_hidden: [{ tokenId: "bob-t-hero", hidden: true }, missing("token", "bob-t-hero")],
  set_tokens_hidden: [{ tokenIds: ["t-hero", "bob-t-hero"], hidden: true }, missing("token", "bob-t-hero")], // prettier-ignore
  edit_scene: [{ ...bobScene, remove: [], put: [{ kind: "light", index: 0, element: { id: "new", position: [1, 1], bright: 1, dim: 1 } }] }, missing("scene", "bob-s1")], // prettier-ignore
  set_door_state: [{ ...bobScene, openingId: "door", state: "open" }, missing("scene", "bob-s1")],
  reveal_secret_door: [{ ...bobScene, openingId: "door" }, missing("scene", "bob-s1")],
  set_ambient_light: [{ ...bobScene, ambientLight: "day" }, missing("scene", "bob-s1")],
  set_curtain: [{ curtain: { lowered: true, imageId: "bob-curtain" } }, missing("file", "bob-curtain")], // prettier-ignore
  // They name nothing: they act on the campaign of the connection, already as they ask.
  set_players_screen_language: [{ language: "en" }, noReference],
  set_active_appearance: [{ creatureId: "bob-hero", appearanceId: "a1" }, missing("creature", "bob-hero")], // prettier-ignore
  apply_damage: [{ creatureIds: ["hero", "bob-hero"], amount: 1 }, missing("creature", "bob-hero")], // prettier-ignore
  apply_healing: [{ creatureIds: ["hero", "bob-hero"], amount: 1 }, missing("creature", "bob-hero")], // prettier-ignore
  add_marker: [{ creatureIds: ["bob-hero"], marker: { type: "dead", visibility: "everyone" } }, missing("creature", "bob-hero")], // prettier-ignore
  remove_marker: [{ creatureIds: ["bob-hero"], marker: { type: "dead" } }, missing("creature", "bob-hero")], // prettier-ignore
  reorder_initiative: [{ creatureIds: ["bob-hero"] }, missing("creature", "bob-hero")],
  add_combatants: [{ combatants: [{ creatureId: "bob-hero", result: 3 }] }, missing("creature", "bob-hero")], // prettier-ignore
  remove_combatants: [{ creatureIds: ["bob-hero"] }, missing("creature", "bob-hero")],
  set_initiative: [{ results: [{ creatureId: "bob-hero", result: 3 }] }, missing("creature", "bob-hero")], // prettier-ignore
  set_temporary_hit_points: [{ creatureIds: ["bob-hero"], amount: 3 }, missing("creature", "bob-hero")], // prettier-ignore
  set_hit_points: [{ creatureId: "bob-hero", current: 3 }, missing("creature", "bob-hero")],
  set_death_saves: [{ creatureId: "bob-hero", successes: 1, failures: 0 }, missing("creature", "bob-hero")], // prettier-ignore
  add_quick_card: [{ owner, card: { name: "N", text: "" } }, missing("creature", "bob-hero")],
  edit_quick_card: [{ owner, cardId: "q1", changes: {} }, missing("creature", "bob-hero")],
  remove_quick_card: [{ owner, cardId: "q1" }, missing("creature", "bob-hero")],
  reorder_quick_cards: [{ owner, cardIds: ["q1"] }, missing("creature", "bob-hero")],
  set_quick_card_uses: [{ creatureId: "bob-hero", cardId: "q1", remaining: 0 }, missing("creature", "bob-hero")], // prettier-ignore
  take_rest: [{ creatureIds: ["bob-hero"], rest: "long_rest" }, missing("creature", "bob-hero")],
  add_tip: [{ tip: { scope: "scene", sceneId: "bob-s1", text: "T" } }, missing("scene", "bob-s1")],
  edit_tip: [{ tipId: "bob-t1", tip: { scope: "general", text: "T" } }, missing("tip", "bob-t1")],
  remove_tip: [{ tipId: "bob-t1" }, missing("tip", "bob-t1")],
  reorder_tips: [{ tipIds: ["bob-t1"] }, missing("tip", "bob-t1")],
  // Ada's table has no combat when they are sent, and a step that is not this one.
  start_combat: [{}, rejected("not_applicable", { reason: "no_combatants" })],
  next_turn: [{ from: { round: 1, creatureId: "bob-hero" } }, rejected("not_applicable", { reason: "no_combat" })], // prettier-ignore
  previous_turn: [{ from: { round: 1, creatureId: "bob-hero" } }, rejected("not_applicable", { reason: "no_combat" })], // prettier-ignore
  end_combat: [{}, noReference],
  undo: [{ stepId: 1 }, rejected("not_applicable", { reason: "changed_elsewhere" })],
  // It names nothing either, and the mode is already this one.
  set_vision_mode: [{ visionMode: "active_highlighted" }, noReference],
  paint_fog: [
    { sceneId: "bob-s1", action: "cover", shape: { type: "brush", points: [[1, 1]], radius: 9 } },
    missing("scene", "bob-s1"),
  ],
  clear_fog: [{ sceneId: "bob-s1" }, missing("scene", "bob-s1")],
  clear_exploration: [{ sceneId: "bob-s1" }, missing("scene", "bob-s1")],
  // When it is supported, it must answer as the others.
  prepare_scene: [{ sceneId: "bob-s1" }, notYet],
};

test("no command reaches the campaign of another owner", async () => {
  expect(Object.keys(CROSSED).sort()).toEqual([...types].sort());
  const { port, database, cookie, bobCookie } = await startWithTables();
  const ada = await openGm(port, cookie);
  const bob = await openGm(port, bobCookie, "bob-c1");
  await ada.run("end_combat");
  const before = dump(database);
  for (const [type, [fields, answer]] of Object.entries(CROSSED)) {
    expect(await ada.run(type, fields), type).toMatchObject(answer);
  }
  await bob.settle();
  expect(bob.received).toHaveLength(3);
  expect(dump(database)).toEqual(before);

  // Not because the commands are wrong: most of them work for Bob.
  let accepted = 0;
  for (const [type, [fields, answer]] of Object.entries(CROSSED)) {
    const isCrossed = (answer as { error?: { code: string } }).error?.code === "not_found";
    if (isCrossed && (await bob.run(type, fields)).type === "accepted") accepted++;
  }
  expect(accepted).toBeGreaterThan(10);
});

test("the players' screen can send no command", async () => {
  const { port, database } = await startWithTables();
  const players = await openPlayers(port);
  const before = dump(database);
  const messages = [
    ...types.map((type) => ({ type, requestId: "r1", ...CROSSED[type][0] })),
    { type: "move_token", requestId: "r1", tokenId: "t-hero", position: [1, 1] },
    { type: "get_state" },
    { type: "open_table", campaignId: "c1" },
  ];
  for (const message of messages) players.socket.send(JSON.stringify(message));
  await vi.waitFor(() => expect(players.received).toHaveLength(messages.length + 2));
  const error = { type: "error", error: { code: "forbidden", params: {} } };
  expect(players.received.slice(2)).toEqual(messages.map(() => error));
  expect(dump(database)).toEqual(before);
});

// What the players receive

test("what the players do not see sends them nothing, and the rest one view", async () => {
  const { port, cookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const players = await openPlayers(port);
  const isSent = async (type: CommandType, fields: object) => {
    const before = players.received.length;
    expect(await gm.run(type, fields)).toMatchObject({ type: "accepted" });
    await players.settle();
    // The other message is the answer that `settle` waits for.
    return players.received.length - before - 1;
  };
  const hidden: [CommandType, object][] = [
    ["move_token", { tokenId: "t-boss", position: [9, 9] }],
    ["move_token", { tokenId: "t-hero-2", position: [9, 9] }],
    ["set_token_size", { tokenId: "t-boss", size: 3 }],
    ["edit_creature", { creatureId: "boss", changes: { name: "Other", maxHitPoints: 99 } }],
    ["edit_creature", { creatureId: "hero", changes: { gmNotes: "Other", armorClass: 2 } }],
    ["set_active_appearance", { creatureId: "boss", appearanceId: "a1" }],
    ["rename_scene", { sceneId: "s1", name: "Other" }],
    ["set_ambient_light", { sceneId: "s3", ambientLight: "day" }],
    ["reorder_scenes", { sceneIds: ["s3", "s2", "s1"] }],
    ["duplicate_creature", { creatureId: "boss" }],
    ["create_monsters_from_template", { templateId: "mt1", count: 3 }],
    ["delete_monster_template", { templateId: "mt1" }],
    ["remove_token", { tokenId: "t-boss" }],
    ["place_tokens", { sceneId: "s1", tokens: [{ creatureId: "boss", position: [1, 1], size: 1, hidden: true }] }], // prettier-ignore
    ["delete_scene", { sceneId: "s3" }],
  ];
  for (const [type, fields] of hidden) expect(await isSent(type, fields), type).toBe(0);
  const copy = gm.state.creatures.find(({ name }) => name === "Other 2");
  expect(await isSent("delete_creature", { creatureId: copy?.id })).toBe(0);
  const together = { tokenIds: ["t-hero", "t-guard"] };
  expect(await isSent("set_tokens_hidden", { ...together, hidden: true })).toBe(1);
  expect(await isSent("set_tokens_hidden", { ...together, hidden: false })).toBe(1);
  // It was its turn, which goes to someone that the players see.
  expect(await isSent("delete_creature", { creatureId: "boss" })).toBe(1);
  expect(await isSent("move_token", { tokenId: "t-hero", position: [9, 9] })).toBe(1);
  expect(await isSent("set_door_state", { sceneId: "s1", openingId: "door", state: "open" })).toBe(1); // prettier-ignore
  expect(await isSent("set_curtain", { curtain: { lowered: true } })).toBe(1);
  // Everything is private while the curtain is down.
  expect(await isSent("move_token", { tokenId: "t-hero", position: [5, 5] })).toBe(0);
  expect(await isSent("show_scene", { sceneId: "s2" })).toBe(1);
});

describe("random commands", () => {
  const STEPS = 400;

  test.each([1, 2, 3, 4])(
    "never send a secret to the players, seed %i",
    async (seed) => {
      const limits = { messageBurst: 1e6 };
      const { port, database, cookie, bobCookie, ada } = await startWithTables({ limits });
      const gm = await openGm(port, cookie);
      const players = await openPlayers(port);
      const other = await openGm(port, bobCookie, "bob-c1");
      const random = makeRandom(seed);
      const expected: PlayersView[] = [playersView(gm.state)];
      let accepted = 0;
      for (let step = 0; step < STEPS; step++) {
        let type = random.pick(types, "next_turn");
        if (type.startsWith("delete") && random.chance(0.6)) type = "place_tokens";
        const before = players.texts.length;
        const answer = await gm.run(type, randomFields(type, gm.state, random));
        if (answer.type === "accepted") accepted++;
        await players.settle();
        const view = JSON.parse(JSON.stringify(playersView(gm.state))) as PlayersView;
        const isNew = JSON.stringify(view) !== JSON.stringify(expected.at(-1));
        if (isNew) expected.push(view);
        expect(players.texts.length - before - 1, type).toBe(isNew ? 1 : 0);

        // Worked out here from what the GM sees, without the code that makes the view.
        const arrived = players.texts.slice(before).join("\n");
        const { tokens, session: shown, monsterTemplates, scenes } = gm.state;
        const hidden = [
          ...tokens.filter(({ hidden, sceneId }) => hidden || sceneId !== shown.sceneId),
          ...monsterTemplates,
          ...scenes,
        ];
        for (const { id } of hidden) expect(arrived).not.toContain(`"${id}"`);
      }
      expect(accepted).toBeGreaterThan(STEPS / 4);
      expect(players.views()).toEqual(JSON.parse(JSON.stringify(expected)));
      expect(players.texts.length).toBeGreaterThan(20);
      const everything = players.texts.join("\n");
      // The ids are random texts, where short ones can appear by chance.
      const secrets = [SECRET, "secret", "gmNotes", "hitPoints", "revision", "bob-"];
      const found = [...secrets, '"c1"', '"u1"'].filter((text) => everything.includes(text));
      expect(found).toEqual([]);
      for (const message of players.received) {
        expect(playersServerMessageSchema.safeParse(message).error).toBeUndefined();
      }

      // The memory, the windows and the database are still the same.
      await other.settle();
      expect(other.received).toHaveLength(3);
      const stored = loadTableState(database, ada);
      expect({ revision: gm.revision, state: gm.state }).toEqual(stored);
      const late = await openGm(port, cookie);
      expect({ revision: late.revision, state: late.state }).toEqual(stored);
    },
    60_000,
  );
});

// Limits

test("who sends too many commands is slowed down, and all are done in order", async () => {
  const { port, cookie } = await startWithTables({
    limits: { messageBurst: 20, messagesPerSecond: 100, stateCost: 0 },
  });
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  const start = performance.now();
  const moves = Array.from({ length: 70 }, (_, index) =>
    first.run("move_token", { tokenId: "t-hero", position: [index, 0] }),
  );
  let done = 0;
  for (const move of moves) void move.then(() => done++);
  // The others do not wait.
  await second.settle();
  expect(done).toBeLessThan(70);
  const answers = await Promise.all(moves);
  expect(performance.now() - start).toBeGreaterThan(450);
  expect(answers.every(({ type }) => type === "accepted")).toBe(true);
  expect(first.state.tokens[0]?.position).toEqual([69, 0]);
});

test("a screen that does not read is dropped, and the others go on", async () => {
  const limits = { maxBufferedBytes: 100_000, messageBurst: 1e6 };
  const { port, cookie } = await startWithTables({ limits });
  const slow = await openGm(port, cookie);
  const gm = await openGm(port, cookie);
  const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  onTestFinished(() => warn.mockRestore());
  slow.socket.pause();
  // Until it fills what the operating system keeps for the connection, which can be many megabytes. Each
  // of these characters takes three bytes.
  for (let index = 0; index < 1_000 && warn.mock.calls.length === 0; index++) {
    const gmNotes = `${index}`.padEnd(20_000, "\u20ac");
    const answer = await gm.run("edit_creature", { creatureId: "hero", changes: { gmNotes } });
    expect(answer.type).toBe("accepted");
  }
  expect(warn).toHaveBeenCalledExactlyOnceWith("Socket closed: it does not read what it receives");
  slow.socket.resume();
  expect(await slow.closed).toBe(1006);
  await gm.settle();
}, 60_000);

test("screens are told that the connection is alive, after the hello", async () => {
  const { port, cookie } = await startWithTables({ limits: { heartbeatMs: 50 } });
  const gm = await openReady(port, { cookie });
  const players = await openPlayers(port);
  for (const { received } of [gm, players]) {
    await vi.waitFor(() => expect(received).toContainEqual({ type: "alive" }));
  }
});

// Restart

test("after a restart the table is as it was, with everything that was accepted", async () => {
  const server = await startWithTables();
  const { port, cookie, dataDir } = server;
  const gm = await openGm(port, cookie);
  await gm.run("move_token", { tokenId: "t-hero", position: [7, 8] });
  await server.close();
  expect(await gm.closed).toBe(1001);
  const database = openDatabase(dataDir);
  const ref = { ownerId: "u1", campaignId: "c1" };
  expect({ revision: gm.revision, state: gm.state }).toEqual(loadTableState(database, ref));
  database.close();
});
