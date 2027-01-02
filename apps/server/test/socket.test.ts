import { once } from "node:events";
import { playersServerMessageSchema } from "@lucerna/schema";
import { expect, test, vi } from "vitest";
import {
  connectRaw,
  HELLO,
  open,
  openReady,
  signedInGm,
  startSignedIn,
  upgradeRequest,
} from "./helpers.ts";
import { openGm, startWithTables } from "./table-fixtures.ts";

const WELCOME = { type: "welcome", protocolVersion: 3 };
const error = (code: string, params = {}) => ({ type: "error", error: { code, params } });
const POLICY_VIOLATION = 1008;
const TOO_BIG = 1009;

test("a valid hello is welcomed", async () => {
  const { port, cookie } = await startSignedIn();
  const { socket, next } = await open(port, { cookie });
  socket.send(HELLO);
  const message = await next();
  expect(message).toEqual(WELCOME);
  expect(playersServerMessageSchema.safeParse(message).success).toBe(true);
});

test("a hello of another version is refused with both versions", async () => {
  const { port, cookie } = await startSignedIn();
  const { socket, next, closed } = await open(port, { cookie });
  socket.send(JSON.stringify({ type: "hello", protocolVersion: 99, campaign: "x" }));
  const params = { supported: 3, received: 99 };
  expect(await next()).toEqual(error("unsupported_protocol_version", params));
  expect(await closed).toBe(POLICY_VIOLATION);
});

test.each([
  ["garbage", "{not json"],
  ["nothing", ""],
  ["null", "null"],
  ["a command", JSON.stringify({ type: "next_turn", requestId: "r1" })],
  ["a hello that claims a role", JSON.stringify({ ...JSON.parse(HELLO), role: "administrator" })],
  ["a binary hello", Buffer.from(HELLO)],
])("%s instead of the hello is refused", async (_, data) => {
  const { port, cookie } = await startSignedIn();
  const { socket, closed, received } = await open(port, { cookie });
  socket.send(data);
  // Comes too late: the connection is already refused.
  socket.send(HELLO);
  expect(await closed).toBe(POLICY_VIOLATION);
  expect(received).toEqual([error("hello_expected")]);
});

test("a client that says nothing is refused after a while", async () => {
  const { port, cookie } = await startSignedIn({ limits: { helloTimeoutMs: 50 } });
  const { closed, received } = await open(port, { cookie });
  expect(await closed).toBe(POLICY_VIOLATION);
  expect(received).toEqual([error("hello_expected")]);
});

test("silent connections leave their place right after the wait", async () => {
  const { port, cookie } = await startSignedIn({
    limits: { helloTimeoutMs: 200, maxConnections: 3 },
  });
  // They ignore the close too.
  for (let i = 0; i < 3; i++)
    await once(await connectRaw(port, upgradeRequest(port, cookie)), "data");
  await expect(open(port, { cookie })).rejects.toThrow("503");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await openReady(port, { cookie });
});

test("a refused client that ignores the close is cut", async () => {
  const { port, cookie } = await startSignedIn({
    limits: { closeTimeoutMs: 100, maxConnections: 1 },
  });
  const silent = await connectRaw(port, upgradeRequest(port, cookie));
  await once(silent, "data");
  // An empty text message, which is not a hello. Clients must mask what they send.
  silent.write(Buffer.from([0x81, 0x80, 0, 0, 0, 0]));
  await once(silent, "data");
  await expect(open(port, { cookie })).rejects.toThrow("503");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await openReady(port, { cookie });
});

test("the wait ends when a table is open, and not with the hello", async () => {
  const limits = { helloTimeoutMs: 150 };
  const { port, cookie } = await startWithTables({ limits });
  const idle = await openReady(port, { cookie });
  const gm = await openGm(port, cookie);
  expect(await idle.closed).toBe(POLICY_VIOLATION);
  expect(idle.received).toEqual([WELCOME, error("hello_expected")]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(gm.socket.readyState).toBe(gm.socket.OPEN);
});

test.each(["before", "after"])(
  "a message too big closes the connection, %s hello",
  async (when) => {
    const { port, cookie } = await startSignedIn();
    const { socket, closed, received } = await (when === "before"
      ? open(port, { cookie })
      : openReady(port, { cookie }));
    socket.send("x".repeat(256 * 1024 + 1));
    expect(await closed).toBe(TOO_BIG);
    expect(received).toEqual(when === "before" ? [] : [WELCOME]);
  },
);

test.each([
  ["a command", JSON.stringify({ type: "next_turn", requestId: "r1" })],
  [
    "a command that claims a role",
    JSON.stringify({ type: "next_turn", requestId: "r2", role: "administrator" }),
  ],
  ["a request for the state", JSON.stringify({ type: "get_state" })],
  [
    "an opening that claims an owner",
    JSON.stringify({ type: "open_table", campaignId: "c1", ownerId: "u1" }),
  ],
  ["another hello", HELLO],
  ["garbage", "{not json"],
  ["a binary opening", Buffer.from(JSON.stringify({ type: "open_table", campaignId: "c1" }))],
  ["a long text", "x".repeat(64 * 1024)],
])("%s instead of the opening is refused, and no state is sent", async (_, message) => {
  const { port, cookie } = await startWithTables();
  const { socket, closed, received } = await openReady(port, { cookie });
  socket.send(message);
  // Comes too late: the connection is already refused.
  socket.send(JSON.stringify({ type: "open_table", campaignId: "c1" }));
  expect(await closed).toBe(POLICY_VIOLATION);
  expect(received).toEqual([WELCOME, error("hello_expected")]);
});

test.each([
  "https://evil.example",
  "http://127.0.0.1:1",
  "http://127.0.0.1",
  "null",
  "",
  "http://127.0.0.1.evil.example",
])("the origin %j is refused", async (origin) => {
  const { port, cookie } = await startSignedIn();
  await expect(open(port, { cookie, origin })).rejects.toThrow("403");
});

test("a request without origin is refused", async () => {
  const { port, cookie } = await startSignedIn();
  const text = upgradeRequest(port, cookie).replace(/Origin: .*\r\n/, "");
  const socket = await connectRaw(port, text);
  const answer = await new Promise<string>((resolve) =>
    socket.once("data", (data) => resolve(data.toString())),
  );
  expect(answer).toMatch(/^HTTP\/1\.1 403 /);
});

test("with a list of origins, only those are accepted", async () => {
  const { port, cookie } = await startSignedIn({ allowedOrigins: ["https://table.example.com"] });
  await openReady(port, { cookie, origin: "https://table.example.com" });
  await expect(open(port, { cookie, origin: "http://table.example.com" })).rejects.toThrow("403");
  await expect(open(port, { cookie })).rejects.toThrow("403");
});

test("only one path accepts sockets", async () => {
  const { port, cookie } = await startSignedIn();
  await expect(open(port, { cookie, path: "/" })).rejects.toThrow("404");
  await expect(open(port, { cookie, path: "/ws/other" })).rejects.toThrow("404");
});

test("connections beyond the limit are refused until one closes", async () => {
  const { port, cookie } = await startSignedIn({ limits: { maxConnections: 2 } });
  const first = await openReady(port, { cookie });
  await openReady(port, { cookie });
  await expect(open(port, { cookie })).rejects.toThrow("503");

  first.socket.close();
  await first.closed;
  await vi.waitFor(() => openReady(port, { cookie }));
});

test("a connection that does not answer pings is dropped, the others stay", async () => {
  const { port, cookie } = await startSignedIn({ limits: { heartbeatMs: 100 } });
  const alive = await openReady(port, { cookie });
  const dead = await openReady(port, { cookie, autoPong: false });
  expect(await dead.closed).toBe(1006);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(alive.socket.readyState).toBe(alive.socket.OPEN);
});

test("without a session the socket is refused, and so are too many of one user", async () => {
  const { port, cookie, dataDir } = await startSignedIn({ limits: { maxConnectionsPerUser: 2 } });
  const other = signedInGm(dataDir, "other");
  await expect(open(port)).rejects.toThrow("401");
  const first = await openReady(port, { cookie });
  await openReady(port, { cookie });
  await expect(open(port, { cookie })).rejects.toThrow("503");
  await openReady(port, { cookie: other });
  first.socket.close();
  await first.closed;
  await vi.waitFor(() => openReady(port, { cookie }));
});
