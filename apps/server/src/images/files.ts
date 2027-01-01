import { closeSync, fstatSync, mkdirSync, openSync } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import { log } from "../log.ts";

// All the images are in one folder. The name of a file is the id of its image, and nothing else is
// ever in that place: what is being received or written has an extension.

export function openImageFolder(dataDir: string): string {
  const folder = path.join(dataDir, "images");
  mkdirSync(folder, { recursive: true });
  return folder;
}

/**
 * Writes the body to a new file as it arrives. Returns false if it has more bytes than allowed. Then, and
 * when the disk fails, the rest is thrown away, so that a browser still sending it can read the answer.
 */
export async function receiveFile(
  request: IncomingMessage,
  file: string,
  maxBytes: number,
): Promise<boolean> {
  const declared = Number(request.headers["content-length"] ?? 0);
  try {
    return declared <= maxBytes && (await writeBody(request, file, maxBytes));
  } finally {
    // After the loop of `writeBody`, which would stop it again. Node cuts who goes on for too long.
    request.resume();
  }
}

async function writeBody(
  request: IncomingMessage,
  file: string,
  maxBytes: number,
): Promise<boolean> {
  const handle = await open(file, "wx");
  try {
    let size = 0;
    // Destroying the request would also close the connection, before the answer.
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) return false;
      await handle.writeFile(chunk as Buffer);
    }
    return true;
  } finally {
    await handle.close();
  }
}

/** When it ends the file is complete and on the disk, even after a power cut. */
export async function writeImageFile(folder: string, id: string, data: Buffer): Promise<void> {
  const file = path.join(folder, id);
  const partial = `${file}.part`;
  try {
    const handle = await open(partial, "wx");
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(partial, file);
    await syncFolder(folder);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}

/** Without it a new name could be lost. Windows cannot do it, and does not need it. */
async function syncFolder(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(folder);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** After their records: in the other order, a crash in between would lose images in use. */
export async function removeImageFiles(folder: string, ids: readonly string[]): Promise<void> {
  for (const id of ids) await removeFile(path.join(folder, id));
}

/** A failure is only in the log: the cleaning will try again. */
export async function removeFile(file: string): Promise<void> {
  try {
    await rm(file, { force: true });
  } catch (error) {
    log.error("The file of an image was not removed", { cause: String(error) });
  }
}

/** Nothing if the file is missing. The caller closes it. */
export function openImageFile(
  folder: string,
  id: string,
): { descriptor: number; bytes: number } | undefined {
  let descriptor: number;
  try {
    descriptor = openSync(path.join(folder, id), "r");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    return { descriptor, bytes: fstatSync(descriptor).size };
  } catch (error) {
    closeSync(descriptor);
    throw error;
  }
}
