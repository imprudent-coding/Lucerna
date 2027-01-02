import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { request, type IncomingMessage } from "node:http";
import path from "node:path";
import {
  playersLinkResponseSchema,
  playersScreenResponseSchema,
  playersServerMessageSchema,
  TABLE_CLOSED,
  type CommandType,
} from "@lucerna/schema";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { SECRET } from "../../../packages/table/test/fixtures.ts";
import { updateUser } from "../src/storage/index.ts";
import { open, openReady, start, type Client } from "./helpers.ts";
import { BOB_PLAYERS_KEY, PLAYERS_KEY, storeFiles } from "./stored-tables.ts";
import { openGm, openPlayers, startWithTables } from "./table-fixtures.ts";

const TRY_AGAIN_LATER = 1013;
const SCREENS = "/players-screens";
const LINK = "/campaigns/c1/players-link";
const PLAYERS = { path: "/ws/players" };

interface Options {
  cookie?: string;
  body?: object;
  headers?: Record<string, string>;
}

/** Calls the API like a page, which may have no cookie. */
const call = (port: number, method: string, target: string, options: Options = {}) =>
  fetch(`http://127.0.0.1:${port}/api${target}`, {
    method,
    headers: {
      Origin: `http://127.0.0.1:${port}`,
      ...(options.cookie !== undefined && { Cookie: options.cookie }),
      ...options.headers,
    },
    ...(options.body && { body: JSON.stringify(options.body) }),
  });

const startWithFiles = async (options: Parameters<typeof startWithTables>[0] = {}) => {
  const server = await startWithTables(options);
  storeFiles(server.dataDir);
  storeFiles(server.dataDir, "bob-");
  return server;
};

/** What a players' screen does before its socket. */
async function showKey(port: number, key = PLAYERS_KEY) {
  const answer = await call(port, "POST", SCREENS, { body: { key } });
  expect(answer.status).toBe(200);
  const { id } = playersScreenResponseSchema.parse(await answer.json());
  const [line = ""] = answer.headers.getSetCookie();
  const cookie = line.split(";")[0] ?? "";
  const load = (image: string, headers = {}, sent: string | undefined = cookie) =>
    call(port, "GET", `${SCREENS}/${id}/images/${image}`, { ...(sent !== "" && { cookie: sent }), headers }); // prettier-ignore
  return { id, line, cookie, load };
}

async function keyOf(answer: Response): Promise<string> {
  return playersLinkResponseSchema.parse(await answer.json()).key ?? "";
}

/** Presents a key on a new socket. Returns how the server closes it. */
async function tryKey(port: number, key: string) {
  const client = await openReady(port, PLAYERS);
  const closed = once(client.socket, "close") as Promise<[number, Buffer]>;
  client.socket.send(JSON.stringify({ type: "open_players_screen", key }));
  const [code, reason] = await closed;
  return { code, reason: reason.toString(), texts: client.texts };
}

function captureLog(): string[] {
  const lines: string[] = [];
  const keep = (text: string | Uint8Array) => lines.push(String(text)) > 0;
  const spies = [process.stdout, process.stderr].map((stream) =>
    vi.spyOn(stream, "write").mockImplementation(keep),
  );
  onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));
  return lines;
}

const WELCOME = '{"type":"welcome","protocolVersion":6}';
const refusedKey = { code: TABLE_CLOSED, reason: "", texts: [WELCOME] };
const notValid = { error: { code: "link_not_valid", params: {} } };
const noImage = (id: string) => ({ error: { code: "not_found", params: { of: "file", id } } });

// The link

test("the owner creates, reads, replaces and revokes the link, which survives a restart", async () => {
  const first = await startWithTables();
  const { cookie, dataDir, database } = first;
  database.exec("DELETE FROM players_links");
  const none = await call(first.port, "GET", LINK, { cookie });
  expect(await none.json()).toEqual({ key: null });
  const created = await call(first.port, "POST", LINK, { cookie });
  expect(created.status).toBe(201);
  expect(created.headers.get("cache-control")).toBe("no-store");
  const key = await keyOf(created);
  // 32 random bytes, in characters that an address can have.
  expect(key).toMatch(/^[\w-]{43}$/);
  const gm = await openGm(first.port, cookie);
  await gm.run("show_scene", { sceneId: "s2" });
  // Not even the GM's windows have it: it is not part of the table.
  expect(gm.texts.join()).not.toContain(key);
  await first.close();

  const { port } = await start({ dataDir });
  expect(await keyOf(await call(port, "GET", LINK, { cookie }))).toBe(key);
  await openPlayers(port, { key });
  const next = await keyOf(await call(port, "POST", LINK, { cookie }));
  expect(next).toMatch(/^[\w-]{43}$/);
  expect(next).not.toBe(key);
  expect(await keyOf(await call(port, "GET", LINK, { cookie }))).toBe(next);
  expect(await tryKey(port, key)).toEqual(refusedKey);
  await openPlayers(port, { key: next });

  for (let i = 0; i < 2; i++) expect((await call(port, "DELETE", LINK, { cookie })).status).toBe(204); // prettier-ignore
  expect(await (await call(port, "GET", LINK, { cookie })).json()).toEqual({ key: null });
  expect(await tryKey(port, next)).toEqual(refusedKey);
});

test.each(["POST", "DELETE"])(
  "%s closes every players' screen of that campaign, and nothing else",
  async (method) => {
    const { port, cookie } = await startWithFiles();
    const gm = await openGm(port, cookie);
    const screens = [await openPlayers(port), await openPlayers(port), await openPlayers(port)];
    const bob = await openPlayers(port, { key: BOB_PLAYERS_KEY });
    const { load } = await showKey(port);
    const shown = await load("map-1");
    expect(await shown.text()).toBe("image map-1");
    const closes = screens.map(({ socket }) => once(socket, "close"));

    expect((await call(port, method, LINK, { cookie })).ok).toBe(true);
    for (const close of closes) expect((await close).map(String)).toEqual([String(TABLE_CLOSED), ""]); // prettier-ignore
    for (const { received } of screens) expect(received).toHaveLength(2);
    expect(await tryKey(port, PLAYERS_KEY)).toEqual(refusedKey);
    const again = await call(port, "POST", SCREENS, { body: { key: PLAYERS_KEY } });
    expect([again.status, await again.json()]).toEqual([404, notValid]);

    // Even for what the browser already has, and while another screen shows the same image.
    if (method === "POST") {
      await openPlayers(port, { key: await keyOf(await call(port, "GET", LINK, { cookie })) });
    }
    const etag = shown.headers.get("etag") ?? "";
    const late = await load("map-1", { "If-None-Match": etag });
    expect([late.status, await late.json()]).toEqual([404, noImage("map-1")]);

    expect(await gm.run("show_scene", { sceneId: "s2" })).toMatchObject({ type: "accepted" });
    await bob.settle();
    expect(bob.views()).toHaveLength(1);
  },
);

test("the key of a deleted campaign is like one that never existed", async () => {
  const { port, cookie } = await startWithFiles();
  await openPlayers(port);
  const { load } = await showKey(port);
  expect((await call(port, "DELETE", "/campaigns/c1", { cookie })).status).toBe(204);
  expect(await tryKey(port, PLAYERS_KEY)).toEqual(await tryKey(port, "never existed"));
  const gone = await call(port, "POST", SCREENS, { body: { key: PLAYERS_KEY } });
  const never = await call(port, "POST", SCREENS, { body: { key: "never existed" } });
  expect(await gone.text()).toBe(await never.text());
  expect((await load("map-1")).status).toBe(404);
});

test("the link works only while its owner can run campaigns", async () => {
  const { port, database, cookie, bobCookie } = await startWithFiles();
  updateUser(database, "bob-u1", (user) => ({ ...user, role: "administrator" }));
  const change = async (body: object) => {
    const answer = await call(port, "PATCH", "/users/u1", { cookie: bobCookie, body });
    expect(answer.status).toBe(200);
  };
  const { load } = await showKey(port);
  for (const [stop, resume] of [
    [{ disabled: true }, { disabled: false }],
    [{ role: "player" }, { role: "gm" }],
  ] as const) {
    const screen = await openPlayers(port);
    await change(stop);
    // The screen tries again: as far as it knows, something is busy.
    expect(await screen.closed).toBe(TRY_AGAIN_LATER);
    for (let i = 0; i < 25; i++) {
      expect(await tryKey(port, PLAYERS_KEY)).toEqual({ ...refusedKey, code: TRY_AGAIN_LATER });
    }
    expect((await load("map-1")).status).toBe(404);
    await change(resume);
    await openPlayers(port);
  }
  // It ends the sessions, but the campaigns are still theirs.
  const screen = await openPlayers(port);
  await change({ role: "administrator" });
  await expect(open(port, { cookie })).rejects.toThrow("401");
  await screen.settle();
  expect(screen.socket.readyState).toBe(screen.socket.OPEN);
});

test("a visitor cannot tell that the owner is disabled, and a link revoked meanwhile is final", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
  const { port, database, bobCookie } = await startWithFiles();
  updateUser(database, "bob-u1", (user) => ({ ...user, role: "administrator" }));
  const screen = await openPlayers(port);
  const ask = async (key: string) => {
    const answer = await call(port, "POST", SCREENS, { body: { key } });
    const headers = [...answer.headers].filter(([name]) => name !== "date");
    return { status: answer.status, headers, text: await answer.text() };
  };
  const body = { disabled: true };
  await call(port, "PATCH", "/users/u1", { cookie: bobCookie, body });
  await screen.closed;
  const paused = await ask(PLAYERS_KEY);
  expect(screen.received).toHaveLength(2);
  for (let i = 0; i < 20; i++) await ask(`wrong-key-${i}`);
  // The same bytes as after too many wrong keys.
  expect(paused).toEqual(await ask("wrong-key-20"));
  expect(paused.status).toBe(429);

  vi.advanceTimersByTime(60_000);
  database.exec("DELETE FROM players_links WHERE campaign_id = 'c1'");
  expect(JSON.parse((await ask(PLAYERS_KEY)).text)).toEqual(notValid);
  expect(await tryKey(port, PLAYERS_KEY)).toEqual(refusedKey);
});

// The socket

test("a players' screen needs no login, and never depends on the one of its browser", async () => {
  const limits = { maxConnectionsPerUser: 2 };
  const { port, cookie } = await startWithTables({ limits });
  const gm = await openGm(port, cookie);
  await openGm(port, cookie);
  await expect(open(port, { cookie })).rejects.toThrow("503");
  const same = await openPlayers(port, { cookie });
  const stale = await openPlayers(port, { cookie: "lucerna_session=ended" });
  const other = await openPlayers(port);
  expect((await call(port, "POST", "/logout", { cookie })).status).toBe(204);
  await gm.closed;
  for (const screen of [same, stale, other]) {
    await screen.settle();
    expect(screen.views()).toHaveLength(1);
  }
});

test.each([
  ["a campaign instead of the key", PLAYERS, { type: "open_table", campaignId: "c1" }],
  ["the key instead of a campaign", {}, { type: "open_players_screen", key: PLAYERS_KEY }],
  ["a key that is too long", PLAYERS, { type: "open_players_screen", key: "x".repeat(201) }],
  ["an empty key", PLAYERS, { type: "open_players_screen", key: "" }],
  ["a claim beside the key", PLAYERS, { type: "open_players_screen", key: PLAYERS_KEY, role: "gm" }], // prettier-ignore
])("%s is refused, even with a login", async (_, options, message) => {
  const { port, cookie } = await startWithTables();
  const client = await openReady(port, { ...options, cookie });
  client.socket.send(JSON.stringify(message));
  expect(await client.closed).toBe(1008);
  const error = { code: "hello_expected", params: {} };
  expect(client.received.slice(1)).toEqual([{ type: "error", error }]);
});

test("the players' socket refuses other sites too", async () => {
  const { port } = await startWithTables();
  await expect(open(port, { ...PLAYERS, origin: "https://evil.example" })).rejects.toThrow("403");
});

test("connections without a key never keep out a screen or a GM", async () => {
  const limits = { maxStrangers: 3, maxConnections: 5, helloTimeoutMs: 300 };
  const { port, cookie } = await startWithTables({ limits });
  const silent: Client[] = [];
  for (let i = 0; i < 5; i++) silent.push(await open(port, PLAYERS));
  // The oldest gave up their places.
  await Promise.all(silent.slice(0, 2).map(({ closed }) => closed));
  const isOpen = ({ socket }: Client) => socket.readyState === socket.OPEN;
  expect(silent.map(isOpen)).toEqual([false, false, true, true, true]);
  const screens = [await openPlayers(port), await openPlayers(port)];
  const gm = await openGm(port, cookie);
  // All the places are taken, and two of them by strangers.
  await openGm(port, cookie);
  await openGm(port, cookie);
  await expect(open(port, PLAYERS)).rejects.toThrow("503");
  expect([...screens, gm].map(isOpen)).toEqual([true, true, true]);
  expect(silent.map(isOpen)).toEqual(silent.map(() => false));
});

test("a stranger who says nothing is closed after a while, and a screen is not", async () => {
  const { port } = await startWithTables({ limits: { helloTimeoutMs: 100 } });
  const screen = await openPlayers(port);
  const silent = await openReady(port, PLAYERS);
  expect(await silent.closed).toBe(1008);
  await screen.settle();
});

test("the screens of one owner are limited, and those of the others are not", async () => {
  const { port } = await startWithTables({ limits: { maxPlayersPerOwner: 2 } });
  const first = await openPlayers(port);
  await openPlayers(port);
  expect((await tryKey(port, PLAYERS_KEY)).code).toBe(TRY_AGAIN_LATER);
  await openPlayers(port, { key: BOB_PLAYERS_KEY });
  first.socket.close();
  await first.closed;
  await vi.waitFor(() => openPlayers(port));
});

test("wrong keys are limited, the right one always works, and no key is in the logs", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
  const lines = captureLog();
  const { port, cookie, database } = await startWithFiles();
  const wrong = (index: number) =>
    call(port, "POST", SCREENS, { body: { key: `wrong-key-${index}` } });
  // The socket and the route count together.
  for (let i = 0; i < 10; i++) expect((await wrong(i)).status).toBe(404);
  for (let i = 0; i < 10; i++) expect((await tryKey(port, `wrong-key-${i}`)).code).toBe(TABLE_CLOSED); // prettier-ignore
  const limited = await wrong(20);
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  expect((await tryKey(port, "wrong-key-21")).code).toBe(TRY_AGAIN_LATER);

  const { load } = await showKey(port);
  const screen = await openPlayers(port);
  expect((await load("map-1")).status).toBe(200);
  const key = await keyOf(await call(port, "POST", LINK, { cookie }));
  await screen.closed;
  await openPlayers(port, { key });
  // Failures are logged, without what caused them.
  database.exec("ALTER TABLE players_links RENAME TO away");
  const failed = await call(port, "POST", SCREENS, { body: { key } });
  expect(failed.status).toBe(500);
  expect((await tryKey(port, key)).code).toBe(1011);
  expect((await load("map-1")).status).toBe(500);

  const log = lines.join("");
  expect(log).toContain("A request failed");
  for (const secret of [key, PLAYERS_KEY, "wrong-key"]) expect(log).not.toContain(secret);
});

// The images

describe("images", () => {
  test("only those of the view shown now, whatever was shown before", async () => {
    const { port, cookie } = await startWithFiles();
    const gm = await openGm(port, cookie);
    const { load } = await showKey(port);
    const names = ["map-1", "map-2", "map-double", "look-1", "look-2", "look-3", "curtain"];
    const allowed = async () => {
      const found: string[] = [];
      for (const name of [...names, "bob-map-1", "missing"]) {
        const answer = await load(name);
        const text = await answer.text();
        if (answer.status === 200) {
          expect(text).toBe(`image ${name}`);
          found.push(name);
        } else {
          expect(answer.status).toBe(404);
          expect(text).toBe(JSON.stringify(noImage(name)));
          expect(answer.headers.get("cache-control")).toBe("no-store");
        }
      }
      return found;
    };
    // The cookie alone opens nothing, until a screen shows something.
    expect(await allowed()).toEqual([]);
    const screen = await openPlayers(port);
    const run = async (type: CommandType, fields: object) => {
      expect(await gm.run(type, fields)).toMatchObject({ type: "accepted" });
      await screen.settle();
    };
    const before = await allowed();
    expect(before).toEqual(["map-1", "look-2"]);
    await run("set_active_appearance", { creatureId: "hero", appearanceId: "a1" });
    expect(await allowed()).toContain("look-1");
    await run("set_token_hidden", { tokenId: "t-hero", hidden: true });
    expect(await allowed()).not.toContain("look-1");
    await run("set_curtain", { curtain: { lowered: true, imageId: "curtain" } });
    // The map behind the curtain can load, without the images of its tokens.
    expect(await allowed()).toEqual(["map-1", "curtain"]);
    await run("show_scene", { sceneId: "s2" });
    expect(await allowed()).toEqual(["map-2", "curtain"]);
    await run("set_curtain", { curtain: { lowered: false } });
    // The hero has a token there too, which is not hidden.
    expect(await allowed()).toEqual(["map-2", "look-1"]);
    screen.socket.close();
    await screen.closed;
    await vi.waitFor(async () => expect(await allowed()).toEqual([]));
  });

  test("the browser asks again at each use, and the address alone opens nothing", async () => {
    const { port, cookie } = await startWithFiles();
    await openPlayers(port);
    await openPlayers(port, { key: BOB_PLAYERS_KEY });
    const ada = await showKey(port);
    const bob = await showKey(port, BOB_PLAYERS_KEY);
    const shown = await ada.load("map-1");
    expect(shown.headers.get("cache-control")).toBe("private, no-cache");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    const etag = shown.headers.get("etag") ?? "";
    expect((await ada.load("map-1", { "If-None-Match": etag })).status).toBe(304);

    // The same name of cookie has one value for each address, and none is the key.
    expect(ada.line).toBe(
      `lucerna_players=${ada.cookie.split("=")[1]}; Path=/api/players-screens/${ada.id}; HttpOnly; SameSite=Strict`,
    );
    expect(ada.line).not.toContain(PLAYERS_KEY);
    for (const sent of ["", "lucerna_players=", "lucerna_players=x", bob.cookie, cookie]) {
      const answer = await ada.load("map-1", { "If-None-Match": etag }, sent);
      expect([answer.status, await answer.json()], sent).toEqual([404, noImage("map-1")]);
    }
    // A GM and a players' screen of the same browser.
    expect((await ada.load("map-1", {}, `${cookie}; ${ada.cookie}`)).status).toBe(200);
    // It is not a login, nor the way to another campaign.
    for (const target of [LINK, "/me", "/campaigns/c1/images/map-1"]) {
      expect((await call(port, "GET", target, { cookie: ada.cookie })).status).toBe(401);
    }
    expect((await bob.load("map-1")).status).toBe(404);
    expect((await bob.load("bob-map-1")).status).toBe(200);
  });

  test("over HTTPS the cookie is Secure, and the plain one does not count", async () => {
    const { port } = await startWithFiles({ trustedProxies: ["127.0.0.1"] });
    await openPlayers(port);
    const headers = { "X-Forwarded-Proto": "https", Origin: `https://127.0.0.1:${port}` };
    const answer = await call(port, "POST", SCREENS, { body: { key: PLAYERS_KEY }, headers });
    const [line = ""] = answer.headers.getSetCookie();
    expect(line).toMatch(/^__Secure-lucerna_players=[\w-]{43}; Path=\/api.*; Secure$/);
    const { load } = await showKey(port);
    const cookie = line.split(";")[0] ?? "";
    expect((await load("map-1", headers, cookie)).status).toBe(200);
    expect((await load("map-1", headers)).status).toBe(404);
  });

  test("a link revoked while an image is loading lets that one end, and no other start", async () => {
    const { port, cookie, dataDir } = await startWithFiles();
    writeFileSync(path.join(dataDir, "images/map-1"), Buffer.alloc(30_000_000, "m"));
    const screen = await openPlayers(port);
    const { id, cookie: opened, load } = await showKey(port);
    const target = `/api${SCREENS}/${id}/images/map-1`;
    const sent = request({ host: "127.0.0.1", port, path: target, headers: { Cookie: opened } });
    sent.end();
    const [response] = (await once(sent, "response")) as [IncomingMessage];
    expect(response.statusCode).toBe(200);
    // Nothing is read yet, and the file is larger than what the connection can hold.
    expect((await call(port, "DELETE", LINK, { cookie })).status).toBe(204);
    expect(await screen.closed).toBe(TABLE_CLOSED);
    expect((await load("map-1")).status).toBe(404);
    expect((await load("look-2")).status).toBe(404);
    let bytes = 0;
    for await (const chunk of response) bytes += (chunk as Buffer).length;
    expect(bytes).toBe(30_000_000);
  });

  test("after a restart the same key and the same cookie work, for what is shown", async () => {
    const first = await startWithFiles();
    const screen = await openPlayers(first.port);
    const { id, cookie } = await showKey(first.port);
    await first.close();
    expect(await screen.closed).toBe(1001);
    const { port } = await start({ dataDir: first.dataDir });
    const load = () => call(port, "GET", `${SCREENS}/${id}/images/map-1`, { cookie });
    expect((await load()).status).toBe(404);
    const again = await openPlayers(port);
    expect(again.views()).toEqual(screen.views());
    expect(await (await load()).text()).toBe("image map-1");
    expect((await showKey(port)).cookie).toBe(cookie);
  });
});

// Secrets

test("nothing private is in any byte that a players' screen receives", async () => {
  const { port, cookie } = await startWithFiles();
  const gm = await openGm(port, cookie);
  const screen = await openPlayers(port);
  const reasons: string[] = [];
  screen.socket.on("close", (_code, reason) => reasons.push(reason.toString()));
  const bytes: string[] = [];
  const keep = async (answer: Response) => {
    bytes.push(JSON.stringify([...answer.headers]), await answer.text());
  };
  await keep(await call(port, "POST", SCREENS, { body: { key: PLAYERS_KEY } }));
  await keep(await call(port, "POST", SCREENS, { body: { key: "wrong" } }));
  await keep(await call(port, "POST", SCREENS, { body: { key: 5, campaignId: "x" } }));
  const { load } = await showKey(port);
  for (const image of ["map-1", "look-2", "map-double", "look-3", "missing"]) {
    await keep(await load(image));
  }
  await gm.run("move_token", { tokenId: "t-hero", position: [7, 7] });
  await gm.run("edit_creature", { creatureId: "boss", changes: { name: `${SECRET} boss` } });
  screen.socket.send(JSON.stringify({ type: "get_state" }));
  await call(port, "PATCH", "/campaigns/c1", { cookie, body: { name: `${SECRET} name`, distanceUnit: "feet" } }); // prettier-ignore
  await screen.settle();
  expect(screen.views().at(-1)).toMatchObject({ distanceUnit: "feet" });
  expect(screen.views()).toHaveLength(3);
  await call(port, "DELETE", LINK, { cookie });
  await screen.closed;
  for (const message of screen.received) {
    expect(playersServerMessageSchema.safeParse(message).error).toBeUndefined();
  }
  const all = [...bytes, ...screen.texts, ...reasons].join("\n");
  expect(all).toContain("image map-1");
  const secrets = [SECRET, '"c1"', '"u1"', "boss", "image look-3", "image map-double", "gmNotes", "revision", PLAYERS_KEY]; // prettier-ignore
  expect(secrets.filter((text) => all.includes(text))).toEqual([]);
});
