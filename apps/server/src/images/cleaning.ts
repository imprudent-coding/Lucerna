import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import type { Database } from "../database.ts";
import { log } from "../log.ts";
import { listImageIds, releaseUnusedImages } from "../storage/index.ts";
import { removeFile, removeImageFiles } from "./files.ts";

const HOUR_MS = 60 * 60 * 1000;
/** For a file without a record. A record could be missing for a mistake, such as an old backup. */
const LEFTOVER_MS = 24 * HOUR_MS;
/** For a file being received or written: much longer than an upload can take. */
const UNFINISHED_MS = HOUR_MS;

/** The names that this server gives. Any other file is not its own. */
const OWN_NAME = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\.upload|\.part)?$/;

/** Cleans now and then every hour. Returns what stops it. */
export function startCleaning(database: Database, folder: string): () => void {
  const run = () => {
    cleanImages(database, folder).catch((error: unknown) =>
      log.error("The images were not cleaned", { cause: String(error) }),
    );
  };
  run();
  const timer = setInterval(run, HOUR_MS);
  timer.unref();
  return () => clearInterval(timer);
}

/** Deletes the images that nothing uses any more, and the files that a crash left behind. */
export async function cleanImages(
  database: Database,
  folder: string,
  now = Date.now(),
): Promise<void> {
  // All the work on the database is before the first wait: then it can be closed at any time.
  const released = releaseUnusedImages(database, now);
  const known = listImageIds(database);
  const row = database
    .prepare<[], { createdAt: string }>("SELECT created_at AS createdAt FROM installation")
    .get();
  const firstStart = Date.parse(row?.createdAt ?? "");

  await removeImageFiles(folder, released);
  let leftovers = 0;
  for (const name of await readdir(folder)) {
    const [, id = "", extension] = OWN_NAME.exec(name) ?? [];
    if (id === "" || (extension === undefined && known.has(id))) continue;
    const file = path.join(folder, name);
    const info = await stat(file).catch(() => undefined);
    if (!info) continue;
    const isFinished = extension === undefined;
    if (now - info.mtimeMs < (isFinished ? LEFTOVER_MS : UNFINISHED_MS)) continue;
    // Images older than the database belong to another one, which may come back from a backup.
    if (isFinished && !(info.mtimeMs > firstStart)) continue;
    await removeFile(file);
    leftovers++;
  }
  if (released.length + leftovers > 0) {
    log.info("Images cleaned", { unused: released.length, leftovers });
  }
}
