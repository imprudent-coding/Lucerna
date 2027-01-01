import type { IncomingMessage } from "node:http";
import type { Image, PlayersView } from "@lucerna/schema";
import { playersFileIds } from "@lucerna/table";
import type { Answer } from "../api/route.ts";
import type { Database } from "../database.ts";
import { log } from "../log.ts";
import { findImage, type CampaignRef } from "../storage/index.ts";
import { openImageFile } from "./files.ts";

const TYPES: Record<Image["format"], string> = { jpeg: "image/jpeg", webp: "image/webp" };

/**
 * For the players' screen: an image only if the view that the screen shows now names it. `view` must be the
 * last one sent, or the one before while the screen is frozen.
 */
export function findPlayersImage(
  database: Database,
  ref: CampaignRef,
  view: PlayersView,
  id: string,
): Image | undefined {
  return playersFileIds(view).has(id) ? findImage(database, ref, id) : undefined;
}

/**
 * The answer with an image that the caller has the right to see, or nothing if its file is missing. The
 * browser keeps the image but asks again at every use, so the right is checked each time.
 */
export function imageAnswer(
  folder: string,
  image: Image,
  request: IncomingMessage,
): Answer | undefined {
  // The content of an id never changes.
  const tag = `"${image.id}"`;
  const headers = {
    "Cache-Control": "private, no-cache",
    ETag: tag,
    Vary: "Cookie",
    // If it is opened alone as a page, it can do nothing.
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
  };
  if (request.headers["if-none-match"]?.includes(tag)) return { status: 304, headers };

  const file = openImageFile(folder, image.id);
  if (!file) {
    log.error("The file of an image is missing", { id: image.id });
    return undefined;
  }
  return { status: 200, file, headers: { ...headers, "Content-Type": TYPES[image.format] } };
}
