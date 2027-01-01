import { open, type FileHandle } from "node:fs/promises";
import { IMAGE_LIMITS, type ApiError, type Image, type ImageKind } from "@lucerna/schema";
import sharp, { type Sharp } from "sharp";
import { log } from "../log.ts";

// The reasons for these numbers are in docs/decisions/0017-images.md.

/** Longest side of a converted token image, in pixels: the one of its picture in the browser. */
const TOKEN_SIDE = 512;
const QUALITY = 90;
const SMALLER_QUALITY = 60;
/** Under a map with transparent parts: the background of the interface. */
const BACKGROUND = "#15120f";
/** Parts of a PNG read before its pixels. A real file has a few. */
const MAX_PNG_CHUNKS = 1_000;
/** Those that can be compressed: each one can expand to 8 MB, even if it is thrown away. */
const MAX_PNG_TEXTS = 50;
/** A progressive JPEG has about ten. Each one goes over the whole image, even if it is empty. */
const MAX_JPEG_SCANS = 100;
/** A map that is larger than this once converted is made again with less detail. */
const MAX_MAP_BYTES = 50_000_000;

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

/** What waits for a conversion, for each user. The first user is the next to be served. */
const waiting = new Map<string, (() => Promise<void>)[]>();
let isConverting = false;

/**
 * Decodes an uploaded file and encodes its pixels again, so that nothing else of it remains: no metadata, and
 * nothing hidden after the image. One at a time, because a large image takes a lot of memory, and
 * users take turns.
 */
export function convertImage(file: string, kind: ImageKind, userId: string): Promise<Conversion> {
  const conversion = new Promise<Conversion>((resolve, reject) => {
    const own = waiting.get(userId) ?? [];
    own.push(() => convert(file, kind).then(resolve, reject));
    waiting.set(userId, own);
  });
  if (!isConverting) void convertWaiting();
  return conversion;
}

async function convertWaiting(): Promise<void> {
  isConverting = true;
  for (let next = waiting.entries().next(); !next.done; next = waiting.entries().next()) {
    const [userId, [work, ...others]] = next.value;
    // After everybody else.
    waiting.delete(userId);
    if (others.length > 0) waiting.set(userId, others);
    await work?.();
  }
  isConverting = false;
}

const refuse = (code: "unsupported_image" | "animated_image" | "damaged_image"): Conversion => ({
  ok: false,
  error: { code, params: {} },
});

async function convert(file: string, kind: ImageKind): Promise<Conversion> {
  const content = await recognize(file);
  if (content === "unknown") return refuse("unsupported_image");
  if (content === "animated") return refuse("animated_image");
  if (content === "slow") return refuse("damaged_image");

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
    const encode = (output: Sharp) => output.toBuffer({ resolveWithObject: true });
    if (kind === "token") {
      const { data, info } = await encode(
        image
          .resize({
            width: TOKEN_SIDE,
            height: TOKEN_SIDE,
            fit: "inside",
            withoutEnlargement: true,
          })
          .webp({ quality: QUALITY, smartSubsample: true }),
      );
      return { ok: true, data, format: "webp", width: info.width, height: info.height };
    }
    image.flatten({ background: BACKGROUND });
    // Without optimizing, the file is 5% larger but the whole image does not have to be in memory.
    const options = { quality: QUALITY, chromaSubsampling: "4:4:4", optimizeCoding: false };
    // With all the colors, thin lines stay sharp.
    let { data, info } = await encode(image.clone().jpeg(options));
    if (data.length > MAX_MAP_BYTES) {
      const smaller = { ...options, quality: SMALLER_QUALITY, chromaSubsampling: "4:2:0" };
      ({ data, info } = await encode(image.clone().jpeg(smaller)));
    }
    return { ok: true, data, format: "jpeg", width: info.width, height: info.height };
  } catch (error) {
    log.info("An uploaded image cannot be decoded", { cause: String(error) });
    return refuse("damaged_image");
  }
}

/** From the content only. The library would show the first frame of an animation as if it were all. */
async function recognize(file: string): Promise<"still" | "animated" | "slow" | "unknown"> {
  const handle = await open(file);
  try {
    const start = await readAt(handle, 0, 21);
    const text = start.toString("latin1");
    if (text.startsWith("\xff\xd8\xff")) {
      return (await hasTooManyScans(handle)) ? "slow" : "still";
    }
    if (text.startsWith("RIFF") && text.startsWith("WEBP", 8)) {
      const isAnimated = text.startsWith("VP8X", 12) && ((start[20] ?? 0) & 2) !== 0;
      return isAnimated ? "animated" : "still";
    }
    if (!text.startsWith("\x89PNG\r\n\x1a\n")) return "unknown";

    let position = 8;
    let texts = 0;
    for (let count = 0; count < MAX_PNG_CHUNKS; count++) {
      const chunk = await readAt(handle, position, 8);
      const type = chunk.toString("latin1", 4);
      if (type === "acTL") return "animated";
      if ((type === "zTXt" || type === "iTXt") && ++texts > MAX_PNG_TEXTS) return "slow";
      // What comes after the first pixels does not make an animation. A cut file is refused later.
      if (type === "IDAT" || chunk.length < 8) return "still";
      position += 12 + chunk.readUInt32BE(0);
    }
    return "unknown";
  } finally {
    await handle.close();
  }
}

/** Follows the markers of a JPEG as a decoder does, so that other data in the file does not count. */
async function hasTooManyScans(handle: FileHandle): Promise<boolean> {
  let scans = 0;
  // Of the next bytes to read. At each turn of the loop it grows, or the file is over.
  let position = 2;
  for (;;) {
    const bytes = await readAt(handle, position, 256 * 1024);
    if (bytes.length < 4) return false;
    // A marker and the length after it are 4 bytes.
    const last = bytes.length - 4;
    let at = 0;
    while (at <= last) {
      const start = bytes.indexOf(0xff, at);
      at = start === -1 ? last + 1 : start;
      if (at > last) break;
      const marker = bytes.readUInt8(at + 1);
      if (marker === END_OF_IMAGE) return false;
      if (marker === START_OF_SCAN && ++scans > MAX_JPEG_SCANS) return true;
      if (marker === 0xff) at += 1;
      // Inside the pixels: a plain 0xff, or a marker without a length. Of those below 0xc0, which do not
      // exist, libjpeg drops only these two bytes and reads on.
      else if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8)) at += 2;
      else at += 2 + bytes.readUInt16BE(at + 2);
    }
    position += at;
  }
}
const START_OF_SCAN = 0xda;
const END_OF_IMAGE = 0xd9;

async function readAt(handle: FileHandle, position: number, length: number): Promise<Buffer> {
  const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position);
  return buffer.subarray(0, bytesRead);
}
