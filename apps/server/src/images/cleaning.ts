import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import type { Database } from "../database.ts";
import { log } from "../log.ts";
import { listImageIds, releaseUnusedImages } from "../storage/index.ts";
import { removeImageFiles } from "./files.ts";

const EVERY_MS = 6 * 60 * 60 * 1000;
/** Much longer than an upload, whose file has no record yet. */
const LEFTOVER_MS = 24 * 60 * 60 * 1000;

/** The names that this server gives. Any other file is not its own. */
const OWN_NAME = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})(\.upload|\.part)?$/;

/** Cleans now and then every few hours. Returns what stops it. */
export function startCleaning(database: Database, folder: string): () => void {
  const run = () => {
    cleanImages(database, folder).catch((error: unknown) =>
      log.error("The images were not cleaned", { cause: String(error) }),
    );
  };
  run();
  const timer = setInterval(run, EVERY_MS);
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
    // Files older than the database belong to another one, which may come back from a backup.
    if (!info || now - info.mtimeMs < LEFTOVER_MS || !(info.mtimeMs > firstStart)) continue;
    await rm(file, { force: true });
    leftovers++;
  }
  if (released.length + leftovers > 0) {
    log.info("Images cleaned", { unused: released.length, leftovers });
  }
}
