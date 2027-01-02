import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { playersView } from "@lucerna/table";
import { expect, onTestFinished, test, vi } from "vitest";
import type { CommandInput } from "../src/backend/backend.ts";
import { createServerTables, sendKey } from "../src/backend/server-tables.ts";

// The browser client and the real server, which is another program that can be killed.

const PROGRAM = path.join(import.meta.dirname, "../../server/test/table-server.ts");
const PLAYERS_KEY = "players-of-u1";

interface Started {
  child: ChildProcess;
  port: number;
  cookie?: string;
}

async function run(dataDir: string, port = 0): Promise<Started> {
  const child = spawn(process.execPath, [PROGRAM, dataDir, String(port)]);
  onTestFinished(() => void child.kill("SIGKILL"));
  let text = "";
  for await (const chunk of child.stdout) {
    text += String(chunk);
    const line = /^\{"port".*$/m.exec(text)?.[0];
    if (line && text.endsWith("\n"))
      return { ...(JSON.parse(line) as Omit<Started, "child">), child };
  }
  throw new Error("The server did not start");
}

async function kill({ child }: Started): Promise<void> {
  child.kill("SIGKILL");
  await once(child, "exit");
}

/** A line to the server that can be cut. */
async function startLine(target: number) {
  const sockets = new Set<Socket>();
  const line = createServer((near) => {
    const far = connect(target, "127.0.0.1");
    for (const socket of [near, far]) {
      sockets.add(socket);
      socket.on("error", () => {});
      socket.on("close", () => sockets.delete(socket));
    }
    near.pipe(far).pipe(near);
  }).listen(0, "127.0.0.1");
  onTestFinished(() => void line.close());
  await once(line, "listening");
  const cut = () => {
    for (const socket of sockets) socket.destroy();
  };
  return { port: (line.address() as AddressInfo).port, cut };
}

/** What the client needs from a page. */
function makePage() {
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { visibilityState: "visible" }));
  onTestFinished(() => void vi.unstubAllGlobals());
}

async function start({ throughLine = false } = {}) {
  makePage();
  const dataDir = mkdtempSync(path.join(tmpdir(), "lucerna-web-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const server = await run(dataDir);
  const line = throughLine ? await startLine(server.port) : undefined;
  const port = line?.port ?? server.port;
  const headers = { Cookie: server.cookie ?? "", Origin: `http://127.0.0.1:${port}` };
  /** What the browser of the players' screen keeps, which has no login. */
  const jar = { cookie: "" };
  const playersHeaders = { Origin: headers.Origin };
  const tables = createServerTables({
    // Node accepts headers here, while a browser adds these by itself.
    createSocket: (path) =>
      new WebSocket(`ws://127.0.0.1:${port}${path}`, {
        headers: path === "/ws" ? headers : playersHeaders,
      } as never),
    openPlayersScreen: (key) =>
      sendKey(key, async (target, options) => {
        const url = `http://127.0.0.1:${port}${target as string}`;
        const answer = await fetch(url, { ...options, headers: playersHeaders });
        jar.cookie = answer.headers.getSetCookie()[0]?.split(";")[0] ?? "";
        return answer;
      }),
    isSignedIn: () =>
      fetch(`http://127.0.0.1:${port}/api/me`, { headers }).then(
        ({ status }) => status === 200,
        () => undefined,
      ),
  });
  const gm = tables.openGmTable("c1");
  const second = tables.openGmTable("c1");
  const players = tables.openPlayersTable(PLAYERS_KEY);
  const screens = [gm, second, players];
  for (const screen of screens) onTestFinished(screen.subscribe(() => {}));
  const areAll = (connection: string) =>
    vi.waitFor(
      () => {
        const all = screens.map((screen) => screen.getSnapshot().connection);
        expect(all).toEqual(screens.map(() => connection));
      },
      { timeout: 15_000, interval: 10 },
    );
  await areAll("connected");
  /** Loads an image as the players' screen does. */
  const load = (image: string) =>
    fetch(`http://127.0.0.1:${port}${players.imageSource(image) as string}`, {
      headers: { Cookie: jar.cookie },
    });
  return { dataDir, server, port, headers, line, tables, gm, second, players, load, areAll };
}

const move = (x: number): CommandInput => ({
  type: "move_token",
  tokenId: "t-hero",
  position: [x, 0],
});

test("both screens come back after the server is killed during a burst, with all that was accepted", async () => {
  const { dataDir, server, gm, second, players, areAll } = await start();
  let accepted = -1;
  let lost = 0;
  const burst = Array.from({ length: 90 }, async (_, index) => {
    const result = await gm.send(move(index));
    if (result.ok) accepted = index;
    else {
      expect(result.error.code).toBe("connection_lost");
      lost++;
    }
    // In the middle of the others, which are already sent.
    if (index === 10) server.child.kill("SIGKILL");
  });
  await Promise.all(burst);
  expect(accepted).toBeGreaterThanOrEqual(10);
  await areAll("reconnecting");
  const stillThere = players.getSnapshot().content;
  expect(stillThere).toMatchObject({ stage: "table" });

  const again = await run(dataDir, server.port);
  await areAll("connected");
  const state = gm.getSnapshot().content;
  const x = state?.tokens[0]?.position[0] ?? -1;
  // A command that lost its answer can have been saved, but no other after the first missing one.
  expect(x).toBeGreaterThanOrEqual(accepted);
  expect(accepted + lost).toBe(89);
  expect(second.getSnapshot().content).toEqual(state);
  expect(players.getSnapshot().content).toEqual(state && JSON.parse(JSON.stringify(playersView(state)))); // prettier-ignore

  expect(await second.send(move(500))).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(gm.getSnapshot().content).toEqual(second.getSnapshot().content));
  await vi.waitFor(() =>
    expect(JSON.stringify(players.getSnapshot().content)).toContain("[500,0]"),
  );
  await kill(again);
}, 40_000);

test("a connection lost during a command settles it, and it is never done twice", async () => {
  const { gm, second, line, areAll } = await start({ throughLine: true });
  const count = () => gm.getSnapshot().content?.creatures.length ?? 0;
  for (let round = 0; round < 6; round++) {
    const before = count();
    const answer = gm.send({ type: "duplicate_creature", creatureId: "hero" });
    // Before it leaves, while it travels, or after.
    if (round > 0) await new Promise((resolve) => setTimeout(resolve, round - 1));
    line?.cut();
    const result = await answer;
    await areAll("connected");
    const made = count() - before;
    expect(made).toBeLessThanOrEqual(1);
    if (result.ok) expect(made).toBe(1);
    else expect(result.error.code).toBe("connection_lost");
    // This window may notice only now that its line was cut.
    const same = () => expect(second.getSnapshot().content).toEqual(gm.getSnapshot().content);
    await vi.waitFor(same, 15_000);
  }
}, 40_000);

test("the end of the login closes the GM's tables and is reported", async () => {
  const { port, headers, tables, gm, players } = await start();
  const ends = vi.fn();
  tables.onSessionEnd(ends);
  const answer = await fetch(`http://127.0.0.1:${port}/api/logout`, { method: "POST", headers });
  expect(answer.status).toBe(204);
  await vi.waitFor(() => expect(gm.getSnapshot().connection).toBe("closed"), 5_000);
  expect(gm.getSnapshot().error).toEqual({ code: "not_signed_in", params: {} });
  expect(ends).toHaveBeenCalled();
  expect(players.getSnapshot().connection).toBe("connected");
}, 20_000);

test("the players' screen outlives the login and a restart, and stops when its link is revoked", async () => {
  const { dataDir, server, port, headers, gm, players, load } = await start();
  const isPlayers = (connection: string) =>
    vi.waitFor(() => expect(players.getSnapshot().connection).toBe(connection), 15_000);
  const call = (method: string, path: string, cookie = headers.Cookie) =>
    fetch(`http://127.0.0.1:${port}/api${path}`, {
      method,
      headers: { ...headers, Cookie: cookie },
    });
  expect(await (await load("map-1")).text()).toBe("image map-1");
  const source = players.imageSource("map-1");

  await kill(server);
  await isPlayers("reconnecting");
  // What is already drawn stays, and its address does not change.
  expect(players.getSnapshot().content).not.toBeNull();
  const again = await run(dataDir, port);
  await isPlayers("connected");
  expect(players.imageSource("map-1")).toBe(source);
  expect(await (await load("map-1")).text()).toBe("image map-1");
  await vi.waitFor(() => expect(gm.getSnapshot().connection).toBe("connected"), 15_000);

  // The image of the next map is there as soon as the view names it, and the old one goes.
  expect((await load("map-2")).status).toBe(404);
  expect(await gm.send({ type: "show_scene", sceneId: "s2" })).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(JSON.stringify(players.getSnapshot().content)).toContain("map-2"));
  expect((await load("map-2")).status).toBe(200);
  expect((await load("map-1")).status).toBe(404);

  const revoked = await call("DELETE", "/campaigns/c1/players-link");
  expect(revoked.status).toBe(204);
  await isPlayers("closed");
  expect(players.getSnapshot()).toEqual({
    connection: "closed",
    content: null,
    error: { code: "link_not_valid", params: {} },
  });
  expect(players.imageSource("map-2")).toBeUndefined();
  expect(gm.getSnapshot().connection).toBe("connected");
  await kill(again);
}, 40_000);
