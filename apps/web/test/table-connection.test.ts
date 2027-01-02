// @vitest-environment jsdom
import { PROTOCOL_VERSION, SESSION_ENDED, TABLE_CLOSED } from "@lucerna/schema";
import { applyCommand } from "@lucerna/table";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { makeCommand, makeContext, tableState } from "../../../packages/table/test/fixtures.ts";
import type { CommandInput, GmTable } from "../src/backend/backend.ts";
import { createServerTables, sendKey } from "../src/backend/server-tables.ts";

/** The server side of a socket, moved by the tests. */
class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  static get last(): FakeSocket {
    return FakeSocket.all.at(-1) as FakeSocket;
  }
  static get openCount(): number {
    return FakeSocket.all.filter(({ isClosed }) => !isClosed).length;
  }

  readonly sent: { type: string; requestId?: string }[] = [];
  readonly path: string;
  isClosed = false;

  constructor(path: string) {
    super();
    this.path = path;
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text) as FakeSocket["sent"][number]);
  }
  close() {
    this.isClosed = true;
  }
  open() {
    this.dispatchEvent(new Event("open"));
  }
  say(message: object) {
    this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(message) }));
  }
  end(code = 1006) {
    this.isClosed = true;
    this.dispatchEvent(new CloseEvent("close", { code }));
  }
  /** Everything up to the first state. */
  welcome(revision = 1, state = tableState()) {
    this.open();
    this.say({ type: "welcome", protocolVersion: PROTOCOL_VERSION });
    this.say({ type: "state", revision, state });
  }
}

const isSignedIn = vi.fn<() => Promise<boolean | undefined>>();
const openPlayersScreen = vi.fn<typeof sendKey>();
const sessionEnds = vi.fn();
const MAX_DELAY_MS = 15_000;
/** Everything connected by a test, which would react to the events of the next one. */
const leaving: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  FakeSocket.all = [];
  isSignedIn.mockReset().mockResolvedValue(true);
  openPlayersScreen.mockReset().mockResolvedValue({ id: "link-1" });
  sessionEnds.mockReset();
});
afterEach(() => {
  for (const leave of leaving.splice(0)) leave();
  vi.runAllTimers();
  vi.useRealTimers();
});

function serverTables() {
  const createSocket = (path: string) => new FakeSocket(path) as unknown as WebSocket;
  const tables = createServerTables({ createSocket, isSignedIn, openPlayersScreen });
  tables.onSessionEnd(sessionEnds);
  return tables;
}

function connect(): { table: GmTable; leave: () => void; listener: () => void } {
  const table = serverTables().openGmTable("c1");
  const listener = vi.fn();
  const leave = table.subscribe(listener);
  leaving.push(leave);
  return { table, listener, leave };
}

/** What the server sends after a move of the hero. */
function moved(x: number, state = tableState()) {
  const fields = { tokenId: "t-hero", position: [x, x] };
  const result = applyCommand(state, makeCommand("move_token", fields), makeContext());
  if (!result.ok) throw new Error("Refused");
  return result;
}
const move = (x: number): CommandInput => ({
  type: "move_token",
  tokenId: "t-hero",
  position: [x, x],
});
const heroOf = (table: GmTable) => table.getSnapshot().content?.tokens[0]?.position;
const LOST = { ok: false, error: { code: "connection_lost", params: {} } };

test("says hello, opens the table and shows the state", () => {
  const { table, listener } = connect();
  expect(table.getSnapshot()).toEqual({ connection: "connecting", content: null, error: null });
  FakeSocket.last.welcome();
  expect(FakeSocket.last.sent).toEqual([
    { type: "hello", protocolVersion: PROTOCOL_VERSION },
    { type: "open_table", campaignId: "c1" },
  ]);
  expect(table.getSnapshot()).toMatchObject({ connection: "connected", error: null });
  expect(heroOf(table)).toEqual([100, 150]);
  expect(listener).toHaveBeenCalledOnce();
  expect(table.getSnapshot()).toBe(table.getSnapshot());
  expect(table.imageSource("map-1")).toBe("/api/campaigns/c1/images/map-1");
});

test("when a command is accepted, the content already has the change", async () => {
  const { table } = connect();
  FakeSocket.last.welcome();
  const before = table.getSnapshot().content;
  const answer = table.send(move(5)).then((result) => ({ result, hero: heroOf(table) }));
  const { requestId } = FakeSocket.last.sent.at(-1) ?? {};
  FakeSocket.last.say({ type: "changes", revision: 2, changes: moved(5).changes });
  FakeSocket.last.say({ type: "accepted", requestId, createdIds: ["new"] });
  expect(await answer).toEqual({
    result: { ok: true, value: { createdIds: ["new"] } },
    hero: [5, 5],
  });
  // What did not change is the same object, so the screen draws only the rest again.
  expect(table.getSnapshot().content?.scenes).toBe(before?.scenes);

  const refused = table.send(move(6));
  const error = { code: "not_found", params: { of: "token", id: "t-hero" } };
  FakeSocket.last.say({
    type: "rejected",
    requestId: FakeSocket.last.sent.at(-1)?.requestId,
    error,
  });
  expect(await refused).toEqual({ ok: false, error });
  expect(heroOf(table)).toEqual([5, 5]);
});

test("a missing revision asks for the state once, and holds the answers until it arrives", async () => {
  const { table } = connect();
  const socket = FakeSocket.last;
  socket.welcome(1);
  let isAnswered = false;
  const answer = table.send(move(7)).then((result) => {
    isAnswered = true;
    return { result, hero: heroOf(table) };
  });
  const { requestId } = socket.sent.at(-1) ?? {};
  socket.say({ type: "changes", revision: 3, changes: moved(7).changes });
  socket.say({ type: "changes", revision: 4, changes: moved(8).changes });
  socket.say({ type: "accepted", requestId, createdIds: [] });
  expect(socket.sent.filter(({ type }) => type === "get_state")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(0);
  expect(isAnswered).toBe(false);
  expect(heroOf(table)).toEqual([100, 150]);

  socket.say({ type: "state", revision: 4, state: moved(8).state });
  expect(await answer).toMatchObject({ result: { ok: true }, hero: [8, 8] });
  socket.say({ type: "changes", revision: 5, changes: moved(9).changes });
  expect(heroOf(table)).toEqual([9, 9]);
});

test("after a lost connection it keeps the content, settles what waits and comes back", async () => {
  const { table } = connect();
  FakeSocket.last.welcome();
  const answer = table.send(move(5));
  FakeSocket.last.end();
  expect(await answer).toEqual(LOST);
  expect(table.getSnapshot()).toMatchObject({ connection: "reconnecting", error: null });
  expect(heroOf(table)).toEqual([100, 150]);
  expect(await table.send(move(6))).toEqual(LOST);

  await vi.advanceTimersByTimeAsync(500);
  expect(FakeSocket.all).toHaveLength(2);
  FakeSocket.last.welcome(9, moved(5).state);
  expect(table.getSnapshot().connection).toBe("connected");
  expect(heroOf(table)).toEqual([5, 5]);
  // No command is repeated by itself.
  expect(FakeSocket.last.sent.map(({ type }) => type)).toEqual(["hello", "open_table"]);
  expect(isSignedIn).not.toHaveBeenCalled();
});

test("the delays grow, are random and have a limit, and start again after a success", async () => {
  connect();
  const delays: number[] = [];
  for (let attempt = 0; attempt < 12; attempt++) {
    const before = Date.now();
    const count = FakeSocket.all.length;
    FakeSocket.last.end();
    while (FakeSocket.all.length === count) await vi.advanceTimersByTimeAsync(10);
    delays.push(Date.now() - before);
  }
  for (const [attempt, delay] of delays.entries()) {
    const longest = Math.min(MAX_DELAY_MS, 500 * 2 ** attempt);
    expect(delay).toBeGreaterThanOrEqual(longest / 2);
    expect(delay).toBeLessThanOrEqual(longest + 10);
  }
  expect(new Set(delays.slice(-6)).size).toBeGreaterThan(1);
  FakeSocket.last.welcome();
  FakeSocket.last.end();
  const count = FakeSocket.all.length;
  await vi.advanceTimersByTimeAsync(510);
  expect(FakeSocket.all).toHaveLength(count + 1);
});

test("a server that accepts and then fails is not asked without pause", async () => {
  const { table } = connect();
  for (let attempt = 0; attempt < 8; attempt++) {
    const socket = FakeSocket.last;
    socket.open();
    socket.say({ type: "welcome", protocolVersion: PROTOCOL_VERSION });
    socket.say({ type: "error", error: { code: "internal_error", params: {} } });
    socket.end(1011);
    while (FakeSocket.last === socket) await vi.advanceTimersByTimeAsync(10);
  }
  const count = FakeSocket.all.length;
  FakeSocket.last.end(1011);
  await vi.advanceTimersByTimeAsync(MAX_DELAY_MS / 2 - 100);
  expect(FakeSocket.all).toHaveLength(count);
  expect(table.getSnapshot()).toMatchObject({ connection: "connecting", error: null });
});

test("it comes back at once when the browser is online or the page is visible again", async () => {
  const { table } = connect();
  for (let attempt = 0; attempt < 8; attempt++) {
    FakeSocket.last.end();
    await vi.advanceTimersByTimeAsync(MAX_DELAY_MS);
  }
  FakeSocket.last.end();
  let count = FakeSocket.all.length;
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.all).toHaveLength(++count);

  FakeSocket.last.end();
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.all).toHaveLength(++count);

  // A connection that works is kept when the page is visible, and replaced on a new network.
  FakeSocket.last.welcome();
  document.dispatchEvent(new Event("visibilitychange"));
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.all).toHaveLength(count);
  const answer = table.send(move(5));
  window.dispatchEvent(new Event("online"));
  expect(await answer).toEqual(LOST);
  expect(table.getSnapshot().connection).toBe("reconnecting");
  expect(FakeSocket.all).toHaveLength(count + 1);
  expect(FakeSocket.openCount).toBe(1);
});

test("a connection where nothing arrives any more is replaced", async () => {
  const { table } = connect();
  const first = FakeSocket.last;
  first.welcome();
  for (let time = 0; time < 120_000; time += 15_000) {
    await vi.advanceTimersByTimeAsync(15_000);
    first.say({ type: "alive" });
  }
  expect(FakeSocket.last).toBe(first);
  await vi.advanceTimersByTimeAsync(37_500);
  expect(table.getSnapshot().connection).toBe("reconnecting");
  await vi.advanceTimersByTimeAsync(500);
  expect(first.isClosed).toBe(true);
  expect(FakeSocket.all).toHaveLength(2);
  // What the old one says late is ignored.
  first.say({ type: "state", revision: 50, state: moved(50).state });
  first.end();
  expect(heroOf(table)).toEqual([100, 150]);
  expect(FakeSocket.openCount).toBe(1);
});

test("another version of the server ends with a clear error, and no loop", async () => {
  const { table } = connect();
  FakeSocket.last.open();
  const error = { code: "unsupported_protocol_version", params: { supported: 3, received: 2 } };
  FakeSocket.last.say({ type: "error", error });
  FakeSocket.last.end(1008);
  expect(table.getSnapshot()).toEqual({ connection: "closed", content: null, error });
  window.dispatchEvent(new Event("online"));
  document.dispatchEvent(new Event("visibilitychange"));
  leaving.push(table.subscribe(() => {}));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(FakeSocket.all).toHaveLength(1);
  expect(await table.send(move(1))).toEqual(LOST);
});

test("a table that does not exist, or no longer, is closed for good", async () => {
  const { table } = connect();
  FakeSocket.last.welcome();
  const answer = table.send(move(5));
  FakeSocket.last.end(TABLE_CLOSED);
  expect(await answer).toEqual(LOST);
  const error = { code: "not_found", params: { of: "campaign", id: "c1" } };
  expect(table.getSnapshot()).toEqual({ connection: "closed", content: null, error });
  expect(table.imageSource("map-1")).toBeUndefined();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(FakeSocket.all).toHaveLength(1);

  const damaged = serverTables().openGmTable("c2");
  leaving.push(damaged.subscribe(() => {}));
  FakeSocket.last.open();
  FakeSocket.last.say({ type: "error", error: { code: "internal_error", params: {} } });
  FakeSocket.last.end(TABLE_CLOSED);
  expect(damaged.getSnapshot()).toMatchObject({
    connection: "closed",
    error: { code: "internal_error" },
  });
});

const PLAYERS_VIEW = {
  type: "view",
  view: {
    stage: "curtain",
    visionMode: "everything",
    language: "en",
    distanceUnit: "feet",
    tips: [],
  },
};
const LINK_NOT_VALID = { code: "link_not_valid", params: {} } as const;

async function connectPlayers() {
  const table = serverTables().openPlayersTable("the key");
  leaving.push(table.subscribe(() => {}));
  await vi.advanceTimersByTimeAsync(0);
  return table;
}

test("the players' screen shows its key, then opens its socket and its images", async () => {
  const table = await connectPlayers();
  expect(openPlayersScreen).toHaveBeenCalledExactlyOnceWith("the key");
  expect(FakeSocket.last.path).toBe("/ws/players");
  FakeSocket.last.open();
  expect(FakeSocket.last.sent.at(-1)).toEqual({ type: "open_players_screen", key: "the key" });
  expect(table.imageSource("map-1")).toBeUndefined();
  FakeSocket.last.say(PLAYERS_VIEW);
  expect(table.imageSource("map-1")).toBe("/api/players-screens/link-1/images/map-1");

  // It comes back by itself, with the same addresses, and never asks about a login.
  FakeSocket.last.end();
  await vi.advanceTimersByTimeAsync(500);
  FakeSocket.last.open();
  FakeSocket.last.say(PLAYERS_VIEW);
  expect(table.getSnapshot().connection).toBe("connected");
  expect(table.imageSource("map-1")).toBe("/api/players-screens/link-1/images/map-1");
  expect(isSignedIn).not.toHaveBeenCalled();

  // Revoked.
  FakeSocket.last.end(TABLE_CLOSED);
  expect(table.getSnapshot()).toEqual({
    connection: "closed",
    content: null,
    error: LINK_NOT_VALID,
  });
  expect(table.imageSource("map-1")).toBeUndefined();
  const count = FakeSocket.all.length;
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(FakeSocket.all).toHaveLength(count);
  expect(openPlayersScreen).toHaveBeenCalledOnce();
  expect(sessionEnds).not.toHaveBeenCalled();
});

test("a link that is not valid closes the players' screen before any socket", async () => {
  openPlayersScreen.mockResolvedValue(LINK_NOT_VALID);
  const table = await connectPlayers();
  expect(table.getSnapshot()).toEqual({
    connection: "closed",
    content: null,
    error: LINK_NOT_VALID,
  });
  expect(FakeSocket.all).toHaveLength(0);
});

test("the players' screen goes on trying without an answer, or when its socket is refused", async () => {
  openPlayersScreen.mockResolvedValue("no_answer");
  const table = await connectPlayers();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(openPlayersScreen.mock.calls.length).toBeGreaterThan(3);
  expect(table.getSnapshot().connection).toBe("connecting");
  openPlayersScreen.mockResolvedValue({ id: "link-1" });
  await vi.advanceTimersByTimeAsync(MAX_DELAY_MS);
  expect(FakeSocket.all).toHaveLength(1);
  // Too many screens, or the server is going away.
  FakeSocket.last.open();
  FakeSocket.last.end(1013);
  await vi.advanceTimersByTimeAsync(MAX_DELAY_MS);
  expect(FakeSocket.all).toHaveLength(2);
  // The link was revoked while it could not connect.
  openPlayersScreen.mockResolvedValue(LINK_NOT_VALID);
  FakeSocket.last.end();
  await vi.advanceTimersByTimeAsync(MAX_DELAY_MS);
  expect(table.getSnapshot().error).toEqual(LINK_NOT_VALID);
});

test("the key goes in the body of a request, and never in an address", async () => {
  const answer = (status: number, body: object | string) =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  const send = vi.fn<typeof fetch>();
  const ask = (response: Response) => {
    send.mockResolvedValueOnce(response);
    return sendKey("the key", send);
  };
  expect(await ask(answer(200, { id: "link-1" }))).toEqual({ id: "link-1" });
  expect(send.mock.calls[0]?.[0]).toBe("/api/players-screens");
  expect(send.mock.calls[0]?.[1]).toMatchObject({ method: "POST", body: '{"key":"the key"}' });
  expect(await ask(answer(404, { error: LINK_NOT_VALID }))).toEqual(LINK_NOT_VALID);
  const invalid = { error: { code: "invalid_message", params: { errors: [], truncated: false } } };
  expect(await ask(answer(400, invalid))).toEqual(LINK_NOT_VALID);
  const busy = { error: { code: "too_many_attempts", params: { seconds: 5 } } };
  expect(await ask(answer(429, busy))).toBe("no_answer");
  expect(await ask(answer(502, "<h1>Bad gateway</h1>"))).toBe("no_answer");
  send.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  expect(await sendKey("the key", send)).toBe("no_answer");
});

test.each(["while connected", "while away"])(
  "the end of the login %s is reported",
  async (when) => {
    const { table } = connect();
    FakeSocket.last.welcome();
    isSignedIn.mockResolvedValue(false);
    if (when === "while connected") FakeSocket.last.end(SESSION_ENDED);
    else {
      FakeSocket.last.end();
      await vi.advanceTimersByTimeAsync(500);
      // Refused before it opens: the browser does not say why.
      FakeSocket.last.end();
    }
    expect(sessionEnds).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(sessionEnds).toHaveBeenCalledOnce();
    const error = { code: "not_signed_in", params: {} };
    expect(table.getSnapshot()).toEqual({ connection: "closed", content: null, error });
    const count = FakeSocket.all.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeSocket.all).toHaveLength(count);
  },
);

test("a new login of the same browser, as after a new password, goes on", async () => {
  const { table } = connect();
  FakeSocket.last.welcome();
  FakeSocket.last.end(SESSION_ENDED);
  await vi.advanceTimersByTimeAsync(500);
  expect(isSignedIn).toHaveBeenCalledOnce();
  FakeSocket.last.welcome();
  expect(table.getSnapshot().connection).toBe("connected");
  expect(sessionEnds).not.toHaveBeenCalled();
});

test("without an answer about the login it goes on trying", async () => {
  connect();
  isSignedIn.mockResolvedValue(undefined);
  FakeSocket.last.end();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(isSignedIn.mock.calls.length).toBeGreaterThan(3);
  expect(FakeSocket.all).toHaveLength(1);
  isSignedIn.mockResolvedValue(true);
  await vi.advanceTimersByTimeAsync(MAX_DELAY_MS);
  expect(FakeSocket.all).toHaveLength(2);
});

test("a quick unmount and mount keep the one connection, and the last one closes it", async () => {
  const { table, leave } = connect();
  leave();
  leave();
  const again = table.subscribe(() => {});
  await vi.advanceTimersByTimeAsync(5_000);
  expect(FakeSocket.all).toHaveLength(1);
  FakeSocket.last.welcome();

  again();
  const answer = table.send(move(5));
  await vi.advanceTimersByTimeAsync(500);
  expect(await answer).toEqual(LOST);
  expect(FakeSocket.openCount).toBe(0);
  expect(table.getSnapshot().connection).toBe("connecting");
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(FakeSocket.all).toHaveLength(1);

  leaving.push(table.subscribe(() => {}));
  expect(FakeSocket.openCount).toBe(1);
});

test("no two connections while the login is being checked", async () => {
  const { table, leave } = connect();
  FakeSocket.last.end();
  let answer: (isIn: boolean) => void = () => {};
  isSignedIn.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  await vi.advanceTimersByTimeAsync(500);
  const first = answer;
  window.dispatchEvent(new Event("online"));
  first(true);
  answer(true);
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.openCount).toBe(1);

  FakeSocket.last.end();
  await vi.advanceTimersByTimeAsync(500);
  leave();
  await vi.advanceTimersByTimeAsync(500);
  answer(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeSocket.openCount).toBe(0);
  expect(sessionEnds).not.toHaveBeenCalled();
  expect(table.getSnapshot().connection).toBe("connecting");
});
