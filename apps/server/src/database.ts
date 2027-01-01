import { mkdirSync } from "node:fs";
import path from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { log } from "./log.ts";
import { MIGRATIONS, type Migration } from "./migrations.ts";

export type Database = BetterSqlite3.Database;

export const DATABASE_FILE = "lucerna.db";
/** How long to wait for another program that is using the file, such as a backup. */
const BUSY_TIMEOUT_MS = 5_000;

/** Opens the database in the folder, creating both if missing, and brings it up to date. */
export function openDatabase(
  dataDir: string,
  migrations: readonly Migration[] = MIGRATIONS,
): Database {
  mkdirSync(dataDir, { recursive: true });
  const database = new BetterSqlite3(path.join(dataDir, DATABASE_FILE), {
    timeout: BUSY_TIMEOUT_MS,
  });
  try {
    // First of all, so that a database of a newer program is not touched.
    readVersion(database, migrations.length);
    // See docs/decisions/0009-server-foundation.md for what these mean for backups.
    database.pragma("journal_mode = WAL");
    database.pragma("synchronous = FULL");
    database.pragma("foreign_keys = ON");
    for (const index of migrations.keys()) migrate(database, migrations, index);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

/**
 * Tells at every call if the database can read its own file. The cause of a problem is only in the
 * log, once for each time it starts.
 */
export function createHealthCheck(database: Database): () => boolean {
  let wasHealthy = true;
  return () => {
    const problem = findProblem(database);
    const healthy = problem === undefined;
    if (!healthy && wasHealthy) log.error("The database does not answer", { cause: problem });
    if (healthy && !wasHealthy) log.info("The database answers again");
    wasHealthy = healthy;
    return healthy;
  };
}

function findProblem(database: Database): string | undefined {
  try {
    const row = database.prepare("SELECT 1 FROM installation").get();
    return row === undefined ? "the installation row is missing" : undefined;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

function migrate(database: Database, migrations: readonly Migration[], index: number): void {
  const migration = migrations[index];
  if (!migration) return;
  const version = index + 1;
  const run = database.transaction(() => {
    // Read under the lock: another process that started together may have just done this one.
    if (readVersion(database, migrations.length) >= version) return;
    database.exec(migration.sql);
    // Written in the same transaction, so the version always tells the truth.
    database.pragma(`user_version = ${version}`);
  });
  try {
    run.immediate();
  } catch (cause) {
    throw new Error(
      `Migration ${version} (${migration.name}) failed and was undone: the database is still at version ${index}`,
      { cause },
    );
  }
}

/** Fails if the database was written by a program that knows more migrations. */
function readVersion(database: Database, known: number): number {
  const version = Number(database.pragma("user_version", { simple: true }));
  if (version > known) {
    throw new Error(
      `The database has version ${version}, but this program only knows up to ${known}: use a newer Lucerna`,
    );
  }
  return version;
}
