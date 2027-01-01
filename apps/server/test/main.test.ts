import { spawn } from "node:child_process";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import path from "node:path";
import Database from "better-sqlite3";
import { expect, onTestFinished, test } from "vitest";
import { DATABASE_FILE } from "../src/database.ts";
import {
  connectRaw,
  get,
  openReady,
  signedInGm,
  temporaryFolder,
  upgradeRequest,
} from "./helpers.ts";

const MAIN = path.join(import.meta.dirname, "../src/main.ts");

interface LogLine {
  time: string;
  level: string;
  message: string;
  port?: number;
}

/** Runs the real program, and reads its log. */
function run(env: Record<string, string>) {
  const child = spawn(process.execPath, [MAIN], {
    env: { PATH: process.env.PATH, LUCERNA_PORT: "0", ...env },
  });
  onTestFinished(() => void child.kill("SIGKILL"));
  const lines: LogLine[] = [];
  let wake = () => {};
  for (const stream of [child.stdout, child.stderr]) {
    let rest = "";
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      const parts = (rest + chunk).split("\n");
      rest = parts.pop() ?? "";
      for (const part of parts) lines.push(JSON.parse(part) as LogLine);
      wake();
    });
  }
  const exited = once(child, "close").then(([code]) => {
    wake();
    return code as number | null;
  });
  const started = async () => {
    for (;;) {
      const port = lines.find(({ message }) => message === "Server started")?.port;
      if (port !== undefined) return port;
      if (child.exitCode !== null) throw new Error(JSON.stringify(lines));
      await new Promise<void>((resolve) => (wake = resolve));
    }
  };
  return { child, lines, exited, started };
}

test.each(["SIGTERM", "SIGINT"] as const)(
  "%s stops the program cleanly, even with open connections",
  async (signal) => {
    const dataDir = temporaryFolder();
    const cookie = signedInGm(dataDir);
    const { child, lines, exited, started } = run({ LUCERNA_DATA_DIR: dataDir });
    const port = await started();
    expect((await get(port, "/health")).status).toBe(200);
    const client = await openReady(port, { cookie });
    // None of these will ever answer or finish.
    const silent = await connectRaw(port, upgradeRequest(port, cookie));
    await once(silent, "data");
    await connectRaw(port, "");
    await connectRaw(port, "GET / HTTP/1.1\r\nHost: x\r\n");

    const before = Date.now();
    child.kill(signal);
    child.kill(signal);
    expect(await client.closed).toBe(1001);
    expect(await exited).toBe(0);
    expect(Date.now() - before).toBeLessThan(4_000);
    expect(lines.at(-1)).toMatchObject({ level: "info", message: "Server stopped" });

    const database = new Database(path.join(dataDir, DATABASE_FILE), { readonly: true });
    expect(database.prepare("SELECT id FROM installation").all()).toHaveLength(1);
    database.close();
  },
  15_000,
);

test("wrong settings stop the program with a clear message", async () => {
  const dataDir = path.join(temporaryFolder(), "data");
  const { lines, exited } = run({ LUCERNA_DATA_DIR: dataDir, LUCERNA_PORT: "abc" });
  expect(await exited).toBe(1);
  expect(lines).toEqual([
    {
      time: expect.any(String) as string,
      level: "error",
      message: 'LUCERNA_PORT must be a number from 0 to 65535, not "abc"',
    },
  ]);
});

test("a database that cannot be used stops the program with a clear message", async () => {
  const dataDir = temporaryFolder();
  const database = new Database(path.join(dataDir, DATABASE_FILE));
  database.exec("PRAGMA user_version = 999");
  database.close();
  const { lines, exited } = run({ LUCERNA_DATA_DIR: dataDir });
  expect(await exited).toBe(1);
  expect(lines.at(-1)).toMatchObject({
    level: "error",
    message: expect.stringContaining("version 999") as string,
  });
});

test("a port already in use stops the program", async () => {
  const other = createServer().listen(0, "127.0.0.1");
  onTestFinished(() => void other.close());
  await once(other, "listening");
  const { port } = other.address() as AddressInfo;
  const { lines, exited } = run({
    LUCERNA_DATA_DIR: temporaryFolder(),
    LUCERNA_PORT: String(port),
  });
  expect(await exited).toBe(1);
  expect(lines.at(-1)?.message).toContain("EADDRINUSE");
});

test("a data folder that cannot be created stops the program", async () => {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder, "file"), "");
  const { lines, exited } = run({ LUCERNA_DATA_DIR: path.join(folder, "file/data") });
  expect(await exited).toBe(1);
  expect(lines.at(-1)).toMatchObject({ level: "error" });
});
