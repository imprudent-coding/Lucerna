import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { SESSION_ENDED, type Role } from "@lucerna/schema";
import { expect, onTestFinished, test } from "vitest";
import { openDatabase } from "../src/database.ts";
import { MIGRATIONS } from "../src/migrations.ts";
import { verifyPassword } from "../src/passwords.ts";
import { createLogin, createUser, readUser, rememberDevice } from "../src/storage/index.ts";
import { openReady, start, temporaryFolder } from "./helpers.ts";

const MAIN = path.join(import.meta.dirname, "../src/main.ts");
const PASSWORD = "a new long password";

/** Runs the real program with this on its standard input. */
async function run(dataDir: string, words: string[], input: string) {
  const child = spawn(process.execPath, [MAIN, ...words], {
    env: { PATH: process.env.PATH, LUCERNA_DATA_DIR: dataDir },
  });
  onTestFinished(() => void child.kill("SIGKILL"));
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  }
  child.stdin.on("error", () => {});
  child.stdin.end(input);
  const [code] = (await once(child, "close")) as [number | null];
  return { code, output };
}

function openWithUsers() {
  const dataDir = temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const add = (id: string, name: string, role: Role, disabled = false) => {
    createUser(database, { id, name, role, disabled, passwordHash: "none" });
    return `lucerna_session=${createLogin(database, id)}`;
  };
  return { dataDir, database, ada: add("ada", "Ada B", "administrator"), gm: add("gm", "gm", "gm"), add }; // prettier-ignore
}

test("gives an administrator a new password while the server runs, which ends the sessions", async () => {
  const { dataDir, database, ada, gm } = openWithUsers();
  rememberDevice(database, "ada");
  const { port } = await start({ dataDir, limits: { heartbeatMs: 100 } });
  const [own, other] = [await openReady(port, { cookie: ada }), await openReady(port, { cookie: gm })]; // prettier-ignore
  const result = await run(dataDir, ["reset-password", "ada b"], `${PASSWORD}\n`);
  expect(result).toMatchObject({ code: 0, output: expect.stringContaining("Ada B") as string });
  expect(result.output).not.toContain(PASSWORD);

  expect(await own.closed).toBe(SESSION_ENDED);
  await expect(openReady(port, { cookie: ada })).rejects.toThrow("401");
  expect(other.socket.readyState).toBe(other.socket.OPEN);
  expect(database.prepare("SELECT * FROM devices").all()).toEqual([]);
  const login = (password: string) =>
    fetch(`http://127.0.0.1:${port}/api/login`, {
      method: "POST",
      headers: { Origin: `http://127.0.0.1:${port}` },
      body: JSON.stringify({ name: "Ada B", password }),
    });
  expect((await login(PASSWORD)).status).toBe(200);
  expect((await login("another password")).status).toBe(401);
}, 20_000);

test("a message from a session that ended elsewhere is not done", async () => {
  const { dataDir, database, ada } = openWithUsers();
  const { port } = await start({ dataDir });
  const { socket, closed, received } = await openReady(port, { cookie: ada });
  database.exec("DELETE FROM logins");
  socket.send(JSON.stringify({ type: "open_table", campaignId: "c1" }));
  expect(await closed).toBe(SESSION_ENDED);
  expect(received).toHaveLength(1);
});

test("enables an administrator again, and reads only the first line", async () => {
  const { dataDir, database, add } = openWithUsers();
  add("eve", "Eve", "administrator", true);
  // The same text in another Unicode form, as the login reads it.
  const { code } = await run(dataDir, ["reset-password", "Eve"], "ﬁne long password\r\nmore\n");
  expect(code).toBe(0);
  const user = readUser(database, "eve");
  expect(user).toMatchObject({ disabled: false, role: "administrator" });
  expect(await verifyPassword("fine long password", user?.passwordHash, "known")).toBe(true);
});

test.each<[string, string[], string, string]>([
  ["a GM", ["reset-password", "gm"], PASSWORD, '"Ada B"'],
  ["an unknown name", ["reset-password", "nobody"], PASSWORD, '"Ada B"'],
  ["no name", ["reset-password"], PASSWORD, '"Ada B"'],
  ["the password in the arguments", ["reset-password", "Ada B", PASSWORD], PASSWORD, '"Ada B"'],
  ["a short password", ["reset-password", "Ada B"], "short\n", "from 12 to 256"],
  ["an empty line", ["reset-password", "Ada B"], "\n", "from 12 to 256"],
  ["no password", ["reset-password", "Ada B"], "", "No password"],
  ["another command", ["reset"], PASSWORD, 'no command "reset"'],
])("%s is refused and changes nothing", async (_, words, input, message) => {
  const { dataDir, database } = openWithUsers();
  const read = () => ["users", "logins"].map((name) => database.prepare(`SELECT * FROM ${name}`).all()); // prettier-ignore
  const before = read();
  const { code, output } = await run(dataDir, words, input);
  expect(code).toBe(1);
  expect(output).toContain(message);
  expect(read()).toEqual(before);
});

test("does not create a database, nor update an old one", async () => {
  const missing = path.join(temporaryFolder(), "data");
  const none = await run(missing, ["reset-password", "Ada"], PASSWORD);
  expect(none).toMatchObject({ code: 1, output: expect.stringContaining("no database") as string });
  expect(existsSync(missing)).toBe(false);

  const dataDir = temporaryFolder();
  const old = openDatabase(dataDir, MIGRATIONS.slice(0, 3));
  onTestFinished(() => void old.close());
  const older = await run(dataDir, ["reset-password", "Ada"], PASSWORD);
  expect(older).toMatchObject({ code: 1, output: expect.stringContaining("older") as string });
  expect(old.pragma("user_version", { simple: true })).toBe(3);
});
