import { once } from "node:events";
import { playersServerMessageSchema } from "@lucerna/schema";
import { expect, test, vi } from "vitest";
import { connectRaw, HELLO, open, openReady, start, upgradeRequest } from "./helpers.ts";

const WELCOME = { type: "welcome", protocolVersion: 1 };
const error = (code: string, params = {}) => ({ type: "error", error: { code, params } });
const POLICY_VIOLATION = 1008;
const TOO_BIG = 1009;

test("a valid hello is welcomed", async () => {
  const { port } = await start();
  const { socket, next } = await open(port);
  socket.send(HELLO);
  const message = await next();
  expect(message).toEqual(WELCOME);
  expect(playersServerMessageSchema.safeParse(message).success).toBe(true);
});

test("a hello of another version is refused with both versions", async () => {
  const { port } = await start();
  const { socket, next, closed } = await open(port);
  socket.send(JSON.stringify({ type: "hello", protocolVersion: 99, campaign: "x" }));
  const params = { supported: 1, received: 99 };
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
  const { port } = await start();
  const { socket, closed, received } = await open(port);
  socket.send(data);
  // Comes too late: the connection is already refused.
  socket.send(HELLO);
  expect(await closed).toBe(POLICY_VIOLATION);
  expect(received).toEqual([error("hello_expected")]);
});

test("a client that says nothing is refused after a while", async () => {
  const { port } = await start({ limits: { helloTimeoutMs: 50 } });
  const { closed, received } = await open(port);
  expect(await closed).toBe(POLICY_VIOLATION);
  expect(received).toEqual([error("hello_expected")]);
});

test("silent connections leave their place right after the wait", async () => {
  const { port } = await start({ limits: { helloTimeoutMs: 200, maxConnections: 3 } });
  // They ignore the close too.
  for (let i = 0; i < 3; i++) await once(await connectRaw(port, upgradeRequest(port)), "data");
  await expect(open(port)).rejects.toThrow("503");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await openReady(port);
});

test("a refused client that ignores the close is cut", async () => {
  const { port } = await start({ limits: { closeTimeoutMs: 100, maxConnections: 1 } });
  const silent = await connectRaw(port, upgradeRequest(port));
  await once(silent, "data");
  // An empty text message, which is not a hello. Clients must mask what they send.
  silent.write(Buffer.from([0x81, 0x80, 0, 0, 0, 0]));
  await once(silent, "data");
  await expect(open(port)).rejects.toThrow("503");
  await new Promise((resolve) => setTimeout(resolve, 400));
  await openReady(port);
});

test("the wait for the hello ends with the hello", async () => {
  const { port } = await start({ limits: { helloTimeoutMs: 50 } });
  const { socket, received } = await openReady(port);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(socket.readyState).toBe(socket.OPEN);
  expect(received).toEqual([WELCOME]);
});

test.each(["before", "after"])(
  "a message too big closes the connection, %s hello",
  async (when) => {
    const { port } = await start();
    const { socket, closed, received } = await (when === "before" ? open(port) : openReady(port));
    socket.send("x".repeat(64 * 1024 + 1));
    expect(await closed).toBe(TOO_BIG);
    expect(received).toEqual(when === "before" ? [] : [WELCOME]);
  },
);

test("every message after the hello is refused, and no state is sent", async () => {
  const { port } = await start();
  const { socket, closed, received } = await openReady(port);
  const messages = [
    JSON.stringify({ type: "next_turn", requestId: "r1" }),
    JSON.stringify({ type: "next_turn", requestId: "r2", role: "administrator" }),
    JSON.stringify({ type: "show_scene", requestId: "r3", sceneId: "s1" }),
    HELLO,
    "{not json",
    Buffer.from([1, 2, 3]),
    "x".repeat(64 * 1024),
  ];
  for (const message of messages) socket.send(message);
  await vi.waitFor(() => expect(received).toHaveLength(messages.length + 1));
  expect(received).toEqual([WELCOME, ...messages.map(() => error("forbidden"))]);
  socket.close();
  await closed;
  expect(received).toHaveLength(messages.length + 1);
});

test.each([
  "https://evil.example",
  "http://127.0.0.1:1",
  "http://127.0.0.1",
  "null",
  "",
  "http://127.0.0.1.evil.example",
])("the origin %j is refused", async (origin) => {
  const { port } = await start();
  await expect(open(port, { origin })).rejects.toThrow("403");
});

test("a request without origin is refused", async () => {
  const { port } = await start();
  const text = upgradeRequest(port).replace(/Origin: .*\r\n/, "");
  const socket = await connectRaw(port, text);
  const answer = await new Promise<string>((resolve) =>
    socket.once("data", (data) => resolve(data.toString())),
  );
  expect(answer).toMatch(/^HTTP\/1\.1 403 /);
});

test("with a list of origins, only those are accepted", async () => {
  const { port } = await start({ allowedOrigins: ["https://table.example.com"] });
  await openReady(port, { origin: "https://table.example.com" });
  await expect(open(port, { origin: "http://table.example.com" })).rejects.toThrow("403");
  await expect(open(port)).rejects.toThrow("403");
});

test("only one path accepts sockets", async () => {
  const { port } = await start();
  await expect(open(port, { path: "/" })).rejects.toThrow("404");
  await expect(open(port, { path: "/ws/other" })).rejects.toThrow("404");
});

test("connections beyond the limit are refused until one closes", async () => {
  const { port } = await start({ limits: { maxConnections: 2 } });
  const first = await openReady(port);
  await openReady(port);
  await expect(open(port)).rejects.toThrow("503");

  first.socket.close();
  await first.closed;
  await vi.waitFor(() => openReady(port));
});

test("a connection that does not answer pings is dropped, the others stay", async () => {
  const { port } = await start({ limits: { heartbeatMs: 100 } });
  const alive = await openReady(port);
  const dead = await openReady(port, { autoPong: false });
  expect(await dead.closed).toBe(1006);
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(alive.socket.readyState).toBe(alive.socket.OPEN);
});

test("a client that does not read the answers is dropped", async () => {
  const { port } = await start({ limits: { maxBufferedBytes: 1_000 } });
  const { socket, closed } = await openReady(port);
  socket.on("error", () => {});
  socket.pause();
  // Enough for the answers to fill what the operating system keeps for the connection.
  for (let i = 0; i < 300_000; i++) socket.send("x");
  await vi.waitFor(() => expect(socket.bufferedAmount).toBe(0), 10_000);
  socket.resume();
  expect(await closed).toBe(1006);
}, 20_000);
