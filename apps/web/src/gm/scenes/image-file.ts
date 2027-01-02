import { IMAGE_LIMITS, MAX_NAME_LENGTH, type ImageKind } from "@lucerna/schema";
import type { BackendError } from "../../backend/backend.ts";

const SIGNATURES = [/^\x89PNG\r\n\x1a\n/, /^\xff\xd8\xff/, /^RIFF[^]{4}WEBP/]; // eslint-disable-line no-control-regex

export const ACCEPTED_IMAGES = "image/png,image/jpeg,image/webp";

/** What the server would refuse after receiving the whole file, or null. The type is in the content. */
export async function checkImageFile(file: File, kind: ImageKind): Promise<BackendError | null> {
  const { megabytes } = IMAGE_LIMITS[kind];
  let start: string;
  try {
    start = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  } catch {
    // A folder, or a file that was moved after it was chosen.
    return { code: "unsupported_image", params: {} };
  }
  if (!SIGNATURES.some((signature) => signature.test(start))) {
    return { code: "unsupported_image", params: {} };
  }
  if (file.size > megabytes * 1_000_000) {
    return { code: "file_too_large", params: { maxMegabytes: megabytes } };
  }
  return null;
}

/** Sizes, dates and words about the grid, which say nothing of the place. */
const NOISE = [
  /\.(?:png|jpe?g|webp)$/i,
  /(?<!\d)\d+\s*[x×]\s*\d+(?:\s*(?:px|ft|squares|grid))?(?!\p{L})/giu,
  /(?<!\d)\d+\s*(?:px|ppi|dpi|pps)(?!\p{L})/giu,
  /(?<!\d)(?:19|20)\d{2}[-_. ]?\d{2}[-_. ]?\d{2}(?!\d)/g,
  /(?<!\p{L})(?:no[-_ ]?grid|gridless|gridded|grid)(?!\p{L})/giu,
  /[([{][\s_\-.,]*[)\]}]/g,
];

/** "old_mill_[33x20]-night.png" becomes "Old mill night". Empty if nothing is left. */
export function sceneNameFrom(fileName: string): string {
  let name = fileName.normalize("NFC").replace(/\p{C}/gu, "");
  for (const noise of NOISE) name = name.replace(noise, " ");
  name = name.replace(/[-_\s]+/g, " ").replace(/^[\s.,]+|[\s.,]+$/g, "");
  if (!/[\p{L}\p{N}]/u.test(name)) return "";
  const short = [...name]
    .slice(0, MAX_NAME_LENGTH / 2)
    .join("")
    .trim();
  return short.charAt(0).toLocaleUpperCase() + short.slice(1);
}
