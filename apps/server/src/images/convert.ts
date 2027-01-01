import { open, type FileHandle } from "node:fs/promises";
import { IMAGE_LIMITS, type ApiError, type Image, type ImageKind } from "@lucerna/schema";
import sharp from "sharp";
import { log } from "../log.ts";

// The reasons for these numbers are in docs/decisions/0017-images.md.

/** Longest side of a converted token image, in pixels: the one of its picture in the browser. */
const TOKEN_SIDE = 512;
const QUALITY = 90;
/** Under a map with transparent parts: the background of the interface. */
const BACKGROUND = "#15120f";
/** Parts of a PNG read before its pixels. A real file has a few. */
const MAX_PNG_CHUNKS = 1_000;

// A conversion uses one thread, and keeps nothing in memory for the next one.
sharp.concurrency(1);
sharp.cache(false);
// The library also reads SVG, PDF and many more: nothing here can make it do so.
sharp.block({ operation: ["VipsForeignLoad"] });
sharp.unblock({
  operation: ["VipsForeignLoadPngFile", "VipsForeignLoadJpegFile", "VipsForeignLoadWebpFile"],
});

export type Conversion =
  | ({ ok: true; data: Buffer } & Pick<Image, "format" | "width" | "height">)
  | { ok: false; error: ApiError };

/**
 * Decodes an uploaded file and encodes its pixels again, so that nothing else of it remains: no metadata, and
 * nothing hidden after the image. One at a time, because a large image takes a lot of memory.
 */
export function convertImage(file: string, kind: ImageKind): Promise<Conversion> {
  const conversion = lastConversion.then(() => convert(file, kind));
  lastConversion = conversion.catch(() => {});
  return conversion;
}
let lastConversion: Promise<unknown> = Promise.resolve();

const refuse = (code: "unsupported_image" | "animated_image" | "damaged_image"): Conversion => ({
  ok: false,
  error: { code, params: {} },
});

async function convert(file: string, kind: ImageKind): Promise<Conversion> {
  const content = await recognize(file);
  if (content === "unknown") return refuse("unsupported_image");
  if (content === "animated") return refuse("animated_image");

  const { side, megapixels } = IMAGE_LIMITS[kind];
  const maxPixels = megapixels * 1_000_000;
  try {
    // Reads the header only.
    const { width, height } = await sharp(file, { limitInputPixels: false }).metadata();
    if (Math.max(width, height) > side || width * height > maxPixels) {
      const params = { width, height, maxSide: side, maxMegapixels: megapixels };
      return { ok: false, error: { code: "image_too_large", params } };
    }

    // It also turns the image as its EXIF data says, and brings its colors to sRGB. `error` refuses
    // files that are cut, and not those with small mistakes that every program accepts.
    const image = sharp(file, { limitInputPixels: maxPixels, failOn: "error" }).autoOrient();
    const format = kind === "map" ? "jpeg" : "webp";
    if (kind === "map") {
      image.flatten({ background: BACKGROUND }).jpeg({
        quality: QUALITY,
        // Thin colored lines stay sharp.
        chromaSubsampling: "4:4:4",
        // The file is 5% larger, but the whole image does not have to be in memory.
        optimizeCoding: false,
      });
    } else {
      image
        .resize({ width: TOKEN_SIDE, height: TOKEN_SIDE, fit: "inside", withoutEnlargement: true })
        .webp({ quality: QUALITY, smartSubsample: true });
    }
    const { data, info } = await image.toBuffer({ resolveWithObject: true });
    return { ok: true, data, format, width: info.width, height: info.height };
  } catch (error) {
    log.info("An uploaded image cannot be decoded", { cause: String(error) });
    return refuse("damaged_image");
  }
}

/** From the content only. The library would show the first frame of an animation as if it were all. */
async function recognize(file: string): Promise<"still" | "animated" | "unknown"> {
  const handle = await open(file);
  try {
    const start = await readAt(handle, 0, 21);
    const text = start.toString("latin1");
    if (text.startsWith("\xff\xd8\xff")) return "still";
    if (text.startsWith("RIFF") && text.startsWith("WEBP", 8)) {
      const isAnimated = text.startsWith("VP8X", 12) && ((start[20] ?? 0) & 2) !== 0;
      return isAnimated ? "animated" : "still";
    }
    if (!text.startsWith("\x89PNG\r\n\x1a\n")) return "unknown";

    let position = 8;
    for (let count = 0; count < MAX_PNG_CHUNKS; count++) {
      const chunk = await readAt(handle, position, 8);
      const type = chunk.toString("latin1", 4);
      if (type === "acTL") return "animated";
      // What comes after the first pixels does not make an animation. A cut file is refused later.
      if (type === "IDAT" || chunk.length < 8) return "still";
      position += 12 + chunk.readUInt32BE(0);
    }
    return "unknown";
  } finally {
    await handle.close();
  }
}

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position);
  return buffer.subarray(0, bytesRead);
}
