import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { connect, type Socket } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { onTestFinished } from "vitest";
import { WebSocket, type RawData } from "ws";
import { startServer, type RunningServer } from "../src/server.ts";
import type { SocketLimits } from "../src/socket.ts";
import { loadWebFiles } from "../src/web-files.ts";

export const HELLO = JSON.stringify({ type: "hello", protocolVersion: 1 });

export function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), "lucerna-test-"));
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export const HASHED_SCRIPT = "/assets/index-Ab_3-xY9.js";

/** A built interface, next to a file that must never be served. */
export function webFolder(): string {
  const parent = temporaryFolder();
  const folder = path.join(parent, "dist");
  mkdirSync(path.join(folder, "assets"), { recursive: true });
  writeFileSync(path.join(parent, "secret.txt"), "secret");
  writeFileSync(path.join(folder, "index.html"), "<title>Test page</title>");
  writeFileSync(path.join(folder, HASHED_SCRIPT), "export {};");
  writeFileSync(path.join(folder, "assets/plain.css"), "body {}");
  return folder;
}

export async function start(
  options: { dataDir?: string; allowedOrigins?: string[]; limits?: Partial<SocketLimits> } = {},
): Promise<RunningServer> {
  const { dataDir = temporaryFolder(), allowedOrigins = [], limits } = options;
  const config = { host: "127.0.0.1", port: 0, dataDir, allowedOrigins };
  const server = await startServer(config, loadWebFiles(webFolder()), limits);
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= server.close());
  onTestFinished(close);
  return { port: server.port, close };
}

export interface Answer {
  status: number | undefined;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Sends the path exactly as it is, while `fetch` would normalize it. */
export function get(port: number, target: string, method = "GET"): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const options = { host: "127.0.0.1", port, path: target, method, agent: false };
    const sent = request(options, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => (body += chunk));
      response.on("end", () =>
        resolve({ status: response.statusCode, headers: response.headers, body }),
      );
    });
    sent.on("error", reject);
    sent.end();
  });
}

export interface Client {
  socket: WebSocket;
  /** The next message not read yet. Fails if the connection closes before. */
  next: () => Promise<unknown>;
  closed: Promise<number>;
  /** All that arrived, read or not. */
  received: unknown[];
}

/** Resolves when the socket is open. Rejects with the status if the server refuses it. */
export function open(
  port: number,
  { origin = `http://127.0.0.1:${port}`, path: socketPath = "/ws", autoPong = true } = {},
): Promise<Client> {
  const socket = new WebSocket(`ws://127.0.0.1:${port}${socketPath}`, { origin, autoPong });
  onTestFinished(() => socket.terminate());
  const received: unknown[] = [];
  let read = 0;
  let wake = () => {};
  socket.on("message", (data: RawData) => {
    received.push(JSON.parse((data as Buffer).toString()));
    wake();
  });
  const closed = new Promise<number>((resolve) => socket.on("close", resolve));
  const next = async () => {
    while (received.length <= read) {
      const arrived = new Promise<"arrived">((resolve) => (wake = () => resolve("arrived")));
      const event = await Promise.race([arrived, closed]);
      if (event !== "arrived" && received.length <= read) throw new Error(`Closed: ${event}`);
    }
    return received[read++];
  };
  return new Promise((resolve, reject) => {
    socket.on("open", () => resolve({ socket, next, closed, received }));
    socket.on("error", reject);
  });
}

/** A client that has done the handshake. */
export async function openReady(port: number, options?: Parameters<typeof open>[1]) {
  const client = await open(port, options);
  client.socket.send(HELLO);
  await client.next();
  return client;
}

/** A plain connection that sends the text and then ignores whatever it gets. */
export function connectRaw(port: number, text: string): Promise<Socket> {
  return new Promise((resolve, reject) => {
    const socket = connect({ port, host: "127.0.0.1", allowHalfOpen: true }, () => {
      socket.off("error", reject);
      socket.on("error", () => {});
      socket.write(text, () => resolve(socket));
    });
    socket.on("error", reject);
    onTestFinished(() => void socket.destroy());
  });
}

export function upgradeRequest(port: number): string {
  return [
    "GET /ws HTTP/1.1",
    `Host: 127.0.0.1:${port}`,
    `Origin: http://127.0.0.1:${port}`,
    "Connection: Upgrade",
    "Upgrade: websocket",
    "Sec-WebSocket-Version: 13",
    `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}`,
    "\r\n",
  ].join("\r\n");
}
