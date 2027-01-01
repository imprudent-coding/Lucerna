import { crc32, deflateSync } from "node:zlib";
import sharp, { type Sharp } from "sharp";

// Every file is made here: none comes from outside.

/** A square pattern of colors, the same at any call. Each color fills an area of 50 x 50 pixels. */
export const COLORS = [
  [200, 30, 30],
  [30, 160, 60],
  [40, 60, 190],
  [230, 220, 90],
] as const;

export function picture(width: number, height: number, channels: 3 | 4 = 3): Sharp {
  const pixels = Buffer.alloc(width * height * channels, 255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = COLORS[(Math.floor(x / 50) + 2 * Math.floor(y / 50)) % 4] ?? [];
      pixels.set(color, (y * width + x) * channels);
    }
  }
  return sharp(pixels, { raw: { width, height, channels } });
}

/** The pixel in the middle of each of the first areas of a file. */
export async function colorsAt(file: string, places: [number, number][]): Promise<number[][]> {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  return places.map(([x, y]) => {
    const start = (y * info.width + x) * info.channels;
    return [...data.subarray(start, start + info.channels)];
  });
}

export function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
}

/** A PNG in gray whose header can lie about its pixels. */
export function pngFile(
  width: number,
  height: number,
  pixels: Buffer = Buffer.alloc((width + 1) * height),
  extra: Buffer[] = [],
): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    pngChunk("IHDR", header),
    ...extra,
    pngChunk("IDAT", deflateSync(pixels)),
    pngChunk("IEND"),
  ]);
}

/** Two frames. Without support for animations, a program shows the first. */
export function animatedPng(): Buffer {
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2);
  return pngFile(60, 40, undefined, [pngChunk("tEXt", Buffer.from("a\0b")), pngChunk("acTL", control)]); // prettier-ignore
}

const riffChunk = (type: string, data: Buffer) => {
  const size = Buffer.alloc(4);
  size.writeUInt32LE(data.length);
  return Buffer.concat([Buffer.from(type), size, data, Buffer.alloc(data.length % 2)]);
};

const uint24 = (value: number) => Buffer.from([value & 255, (value >> 8) & 255, value >> 16]);

export async function animatedWebp(): Promise<Buffer> {
  const [width, height] = [60, 40];
  const still = await picture(width, height).webp().toBuffer();
  const size = Buffer.concat([uint24(width - 1), uint24(height - 1)]);
  const frame = Buffer.concat([uint24(0), uint24(0), size, uint24(100), Buffer.from([0])]);
  const content = Buffer.concat([
    Buffer.from("WEBP"),
    riffChunk("VP8X", Buffer.concat([Buffer.from([2, 0, 0, 0]), size])),
    riffChunk("ANIM", Buffer.alloc(6)),
    // The image of a still file starts after the 12 bytes of its header.
    ...[1, 2].map(() => riffChunk("ANMF", Buffer.concat([frame, still.subarray(12)]))),
  ]);
  return riffChunk("RIFF", content);
}

/** A JPEG taken by a phone held upright: to be turned, and with the place where it was taken. */
export const phonePhoto = (width: number, height: number) =>
  picture(width, height)
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Copyright: "SECRET-AUTHOR", Make: "SECRET-CAMERA" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "45/1 27/1 51/1" },
    })
    .jpeg({ quality: 95 })
    .toBuffer();
