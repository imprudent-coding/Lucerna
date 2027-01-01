import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface WebFile {
  content: Buffer;
  type: string;
  cacheControl: string;
}

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/** The pages of the interface, which reads the address itself. */
const PAGES = ["/", "/demo", "/demo/"];

/** What Vite writes: a hash of the content before the extension. */
const HASHED = /^\/assets\/.+-[\w-]{8}\.\w+$/;

/**
 * Reads the built interface into memory, by URL path. Requests only look up this map and never
 * reach the disk, so no path can lead out of the folder. Empty if the interface is not built.
 */
export function loadWebFiles(folder: string): ReadonlyMap<string, WebFile> {
  const files = new Map<string, WebFile>();
  for (const file of existsSync(folder) ? listFiles(folder) : []) {
    const url = `/${path.relative(folder, file).split(path.sep).join("/")}`;
    files.set(url, {
      content: readFileSync(file),
      type: TYPES[path.extname(file)] ?? "application/octet-stream",
      cacheControl: HASHED.test(url) ? "public, max-age=31536000, immutable" : "no-cache",
    });
  }
  const index = files.get("/index.html");
  if (index) for (const page of PAGES) files.set(page, index);
  return files;
}

/** Links are left out, to files and to folders: they could lead anywhere. */
function listFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return listFiles(file);
    return entry.isFile() ? [file] : [];
  });
}
