import { IMAGE_LIMITS, type ImageKind } from "@lucerna/schema";
import type { Result } from "../backend/backend.ts";
import type { StoredImage } from "./sync.ts";

/** As on the server: the longest side of the picture of a token. */
const TOKEN_SIDE = 512;
const QUALITY = 0.9;

/** What the server does with an uploaded image, as far as it is useful here. */
export async function prepareImage(file: Blob, kind: ImageKind): Promise<Result<StoredImage>> {
  let source: Blob;
  let bitmap: ImageBitmap;
  try {
    // A copy, because the file of the visitor can be moved or changed.
    source = new Blob([await file.arrayBuffer()], { type: file.type });
    bitmap = await createImageBitmap(source);
  } catch {
    return { ok: false, error: { code: "damaged_image", params: {} } };
  }
  try {
    const { width, height } = bitmap;
    const { side: maxSide, megapixels: maxMegapixels } = IMAGE_LIMITS[kind];
    if (Math.max(width, height) > maxSide || width * height > maxMegapixels * 1_000_000) {
      const params = { width, height, maxSide, maxMegapixels };
      return { ok: false, error: { code: "image_too_large", params } };
    }
    const scale = TOKEN_SIDE / Math.max(width, height);
    if (kind === "map" || scale >= 1) return { ok: true, value: { width, height, source } };
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
    );
    const context = canvas.getContext("2d");
    if (!context) return { ok: false, error: { code: "damaged_image", params: {} } };
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const smaller = await canvas.convertToBlob({ type: "image/webp", quality: QUALITY });
    return {
      ok: true,
      value: { width: canvas.width, height: canvas.height, source: smaller },
    };
  } finally {
    bitmap.close();
  }
}
