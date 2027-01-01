import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import BetterSqlite3 from "better-sqlite3";
import { expect, onTestFinished, test, vi } from "vitest";
import { createHealthCheck, DATABASE_FILE, openDatabase, type Database } from "../src/database.ts";
import { MIGRATIONS, type Migration } from "../src/migrations.ts";
import { start, temporaryFolder } from "./helpers.ts";

const NOTES: Migration = {
  name: "notes",
  sql: "CREATE TABLE notes (text TEXT); INSERT INTO notes VALUES ('kept');",
};
const BROKEN: Migration = {
  name: "broken",
  sql: "DELETE FROM notes; CREATE TABLE half (id TEXT); INSERT INTO missing VALUES (1);",
};

function open(folder: string, migrations?: readonly Migration[]): Database {
  const database = openDatabase(folder, migrations);
  onTestFinished(() => {
    if (database.open) database.close();
  });
  return database;
}

const version = (database: Database) => database.pragma("user_version", { simple: true });
const installation = (database: Database) =>
  database.prepare("SELECT id, created_at FROM installation").all();

test("creates the folder, the file and the installation row", () => {
  const database = open(path.join(temporaryFolder(), "new/data"));
  expect(version(database)).toBe(MIGRATIONS.length);
  expect(installation(database)).toEqual([
    {
      id: expect.stringMatching(/^[0-9a-f]{32}$/) as string,
      created_at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) as string,
    },
  ]);
});

test("sets the pragmas", () => {
  const database = open(temporaryFolder());
  const pragma = (name: string) => database.pragma(name, { simple: true });
  expect(pragma("journal_mode")).toBe("wal");
  expect(pragma("foreign_keys")).toBe(1);
  expect(pragma("synchronous")).toBe(2);
  expect(pragma("busy_timeout")).toBe(5_000);
});

test("opening again keeps the data and runs only the new migrations", () => {
  const folder = temporaryFolder();
  const first = open(folder);
  const row = installation(first);
  first.close();

  const second = open(folder, [...MIGRATIONS, NOTES]);
  expect(installation(second)).toEqual(row);
  expect(version(second)).toBe(MIGRATIONS.length + 1);
  second.close();

  const third = open(folder, [...MIGRATIONS, NOTES]);
  expect(third.prepare("SELECT text FROM notes").all()).toEqual([{ text: "kept" }]);
});

test("a failed migration is undone, and the next start can go on", () => {
  const folder = temporaryFolder();
  const before = open(folder, [...MIGRATIONS, NOTES]);
  const row = installation(before);
  before.close();

  expect(() => openDatabase(folder, [...MIGRATIONS, NOTES, BROKEN])).toThrow(
    new RegExp(
      `Migration ${MIGRATIONS.length + 2} \\(broken\\) failed.*still at version ${MIGRATIONS.length + 1}`,
    ),
  );

  const after = open(folder, [...MIGRATIONS, NOTES]);
  expect(version(after)).toBe(MIGRATIONS.length + 1);
  expect(installation(after)).toEqual(row);
  expect(after.prepare("SELECT text FROM notes").all()).toEqual([{ text: "kept" }]);
  expect(after.prepare("SELECT name FROM sqlite_schema WHERE name = 'half'").all()).toEqual([]);
});

/** Opens the database in another process. Resolves with the version, or the error. */
async function openElsewhere(folder: string): Promise<string> {
  const module = pathToFileURL(path.join(import.meta.dirname, "../src/database.ts")).href;
  const code = `
    const { openDatabase } = await import(${JSON.stringify(module)});
    const database = openDatabase(${JSON.stringify(folder)});
    console.log(database.pragma("user_version", { simple: true }));`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", code]);
  onTestFinished(() => void child.kill("SIGKILL"));
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  }
  await once(child, "close");
  return output.trim();
}

test("a migration done by another process during the wait for the lock is not repeated", async () => {
  const folder = temporaryFolder();
  const first = open(folder, []);
  first.exec("BEGIN IMMEDIATE");
  const other = openElsewhere(folder);
  // By now the other process has read version 0 and waits for the lock.
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  for (const { sql } of MIGRATIONS) first.exec(sql);
  first.pragma(`user_version = ${MIGRATIONS.length}`);
  first.exec("COMMIT");

  expect(await other).toBe(String(MIGRATIONS.length));
  expect(installation(first)).toHaveLength(1);
});

test("processes that start together on a new folder all succeed", async () => {
  const folder = temporaryFolder();
  const versions = await Promise.all(Array.from({ length: 6 }, () => openElsewhere(folder)));
  expect(versions).toEqual(Array(6).fill(String(MIGRATIONS.length)));
  expect(installation(open(folder))).toHaveLength(1);
}, 20_000);

test("the cause of a health problem is logged once for each change", () => {
  const lines: string[] = [];
  const capture = (text: unknown) => lines.push(String(text)) > 0;
  const out = vi.spyOn(process.stdout, "write").mockImplementation(capture);
  const err = vi.spyOn(process.stderr, "write").mockImplementation(capture);
  onTestFinished(() => {
    out.mockRestore();
    err.mockRestore();
  });
  const database = open(temporaryFolder());
  const isHealthy = createHealthCheck(database);
  expect([isHealthy(), isHealthy()]).toEqual([true, true]);
  expect(lines).toEqual([]);

  database.exec("ALTER TABLE installation RENAME TO moved");
  expect([isHealthy(), isHealthy()]).toEqual([false, false]);
  database.exec("ALTER TABLE moved RENAME TO installation");
  expect([isHealthy(), isHealthy()]).toEqual([true, true]);
  database.exec("DELETE FROM installation");
  expect([isHealthy(), isHealthy()]).toEqual([false, false]);

  expect(lines.map((line) => JSON.parse(line) as unknown)).toMatchObject([
    { level: "error", cause: "no such table: installation" },
    { level: "info", message: "The database answers again" },
    { level: "error", cause: "the installation row is missing" },
  ]);
});

test("a database of a newer program is refused and not changed", () => {
  const folder = temporaryFolder();
  open(folder, [...MIGRATIONS, NOTES]).close();
  const file = path.join(folder, DATABASE_FILE);
  const content = readFileSync(file);

  expect(() => openDatabase(folder)).toThrow(
    new RegExp(`version ${MIGRATIONS.length + 1}.*up to ${MIGRATIONS.length}:.*newer Lucerna`),
  );
  expect(readFileSync(file).equals(content)).toBe(true);
});

test("a file that is not a database is refused and not changed", () => {
  const folder = temporaryFolder();
  const file = path.join(folder, DATABASE_FILE);
  const content = "not a database ".repeat(100);
  writeFileSync(file, content);
  expect(() => openDatabase(folder)).toThrow(/not a database/);
  expect(readFileSync(file, "utf8")).toBe(content);
});

test("after a clean stop the folder holds one file, so copying it is a backup", async () => {
  const dataDir = temporaryFolder();
  const readRow = () => {
    const database = new BetterSqlite3(path.join(dataDir, DATABASE_FILE), { readonly: true });
    const rows = installation(database);
    database.close();
    return rows;
  };
  await (await start({ dataDir })).close();
  const copy = temporaryFolder();
  writeFileSync(path.join(copy, DATABASE_FILE), readFileSync(path.join(dataDir, DATABASE_FILE)));
  const row = readRow();
  expect(row).toHaveLength(1);

  // The server starts again on the same data, and on the copy.
  await (await start({ dataDir })).close();
  expect(readRow()).toEqual(row);
  expect(installation(open(copy))).toEqual(row);
});
