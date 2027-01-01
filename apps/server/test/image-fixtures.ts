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

const jpegSegment = (marker: number, data: number[]) =>
  Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255, ...data]);

/** From text with 0 and 1. The end is filled with 1, and a 0 follows each 0xff. */
function jpegBits(bits: string): Buffer {
  const bytes = bits.match(/.{1,8}/g) ?? [];
  const values = bytes.map((byte) => parseInt(byte.padEnd(8, "1"), 2));
  return Buffer.from(values.flatMap((value) => (value === 0xff ? [0xff, 0] : [value])));
}

/**
 * A valid progressive JPEG, all gray, with up to 2,646 scans after the first: each has one bit of one
 * coefficient of one color, so it is tiny but takes as long as the image is large. With `hidden`, before the
 * second scan there is a marker that decoders throw away alone. Who trusts the length after it jumps
 * over 60 kB of scans.
 */
export function jpegWithScans(
  width: number,
  height: number,
  scans: number,
  hidden = false,
): Buffer {
  const blocks = Math.ceil(width / 8) * Math.ceil(height / 8);
  const half = Math.ceil(blocks / 2);
  const [COLORS, BITS] = [[1, 2, 3], 14];
  const oneCode = [1, ...Array<number>(15).fill(0)];
  const twoCodes = [1, 1, ...Array<number>(14).fill(0)];

  // "Nothing in the next blocks": for 2^14 blocks and more the code is 0, for one block it is 10.
  const runs = blocks < 2 ** 14 ? 0 : Math.ceil(blocks / (2 ** 15 - 1));
  const empty = Array.from({ length: runs }, (_, index) => {
    const length = Math.floor(((index + 1) * blocks) / runs) - Math.floor((index * blocks) / runs);
    return `0${(length - 2 ** 14).toString(2).padStart(14, "0")}`;
  });
  const nothing = jpegBits(runs > 0 ? empty.join("") : "10".repeat(blocks));

  const parts: Buffer[] = [];
  for (let bit = BITS - 1; bit >= 0; bit--) {
    const before = bit === BITS - 1 ? 0 : bit + 1;
    for (const color of COLORS) {
      for (let place = 1; place < 64; place++) {
        if (parts.length >= 2 * (scans - 1)) break;
        const header = [1, color, 0, place, place, (before << 4) | bit];
        parts.push(jpegSegment(0xda, header), nothing);
      }
    }
  }
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    jpegSegment(0xdb, [0, ...Array<number>(64).fill(1)]),
    jpegSegment(0xc2, [8, height >> 8, height & 255, width >> 8, width & 255, 3, ...COLORS.flatMap((color) => [color, 0x11, 0])]), // prettier-ignore
    jpegSegment(0xc4, [0x00, ...oneCode, 0]),
    jpegSegment(0xc4, [0x10, ...twoCodes, 0xe0, 0x00]),
    ...(hidden ? [jpegSegment(0xdd, [half >> 8, half & 255])] : []),
    jpegSegment(0xda, [3, ...COLORS.flatMap((color) => [color, 0]), 0, 0, 0]),
    ...(hidden
      ? [
          jpegBits("0".repeat(half * 3)),
          Buffer.from([0xff, 0x02, 0xea, 0x60, 0xff, 0xd0]),
          jpegBits("0".repeat((blocks - half) * 3)),
          jpegSegment(0xdd, [0, 0]),
        ]
      : [jpegBits("0".repeat(blocks * 3))]),
    ...parts,
    Buffer.from([0xff, 0xd9]),
  ]);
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
