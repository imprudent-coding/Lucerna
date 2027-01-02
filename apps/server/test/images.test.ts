import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"; // prettier-ignore
import { open as openFile } from "node:fs/promises";
import { request, type ClientRequest } from "node:http";
import { gzipSync, deflateSync } from "node:zlib";
import path from "node:path";
import { imageResponseSchema, type Image, type ImageKind, type PlayersView } from "@lucerna/schema";
import { applyCommand, playersView } from "@lucerna/table";
import sharp from "sharp";
import { describe, expect, onTestFinished, test, vi } from "vitest";
import { cleanFileName } from "../src/api/images.ts";
import { openDatabase, type Database } from "../src/database.ts";
import { cleanImages } from "../src/images/cleaning.ts";
import { convertImage } from "../src/images/convert.ts";
import { findPlayersImage, imageAnswer } from "../src/images/deliver.ts";
import {
  createImage,
  createLogin,
  createUser,
  deleteCampaign,
  findImage,
  loadGameState,
  releaseUnusedImages,
  saveChanges,
  updateUser,
  type CampaignRef,
} from "../src/storage/index.ts";
import { start, temporaryFolder } from "./helpers.ts";
import {
  animatedPng,
  animatedWebp,
  COLORS,
  colorsAt,
  jpegWithScans,
  phonePhoto,
  picture,
  pngChunk,
  pngFile,
} from "./image-fixtures.ts";
import { createFullCampaign, creature, scene, user } from "./storage-fixtures.ts";

const DAY = 24 * 60 * 60 * 1000;

interface Answer {
  status: number | undefined;
  headers: Record<string, string | string[] | undefined>;
  content: Buffer;
  json: () => unknown;
}

function send(
  port: number,
  method: string,
  target: string,
  cookie: string | undefined,
  headers: Record<string, string> = {},
): { sent: ClientRequest; answer: Promise<Answer> } {
  const sent = request({
    host: "127.0.0.1",
    port,
    path: target,
    method,
    agent: false,
    headers: {
      Origin: `http://127.0.0.1:${port}`,
      ...(cookie !== undefined && { Cookie: cookie }),
      ...headers,
    },
  });
  const answer = new Promise<Answer>((resolve, reject) => {
    sent.on("error", reject);
    sent.on("response", (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk: Buffer) => chunks.push(chunk));
      response.on("error", reject);
      response.on("end", () => {
        const content = Buffer.concat(chunks);
        const { statusCode: status, headers } = response;
        resolve({ status, headers, content, json: () => JSON.parse(content.toString()) as unknown }); // prettier-ignore
      });
    });
  });
  return { sent, answer };
}

/** A server with two GMs, each with a full campaign. */
async function startWithCampaigns() {
  const dataDir = temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const add = (id: string) => {
    const ref: CampaignRef = { ownerId: id, campaignId: `${id}-campaign` };
    createUser(database, user(id));
    createFullCampaign(database, ref);
    return { ref, cookie: `lucerna_session=${createLogin(database, id)}` };
  };
  const ada = add("ada");
  const bob = add("bob");
  const running = await start({ dataDir });
  const { port } = running;
  const close = () => running.close();
  const folder = path.join(dataDir, "images");

  const upload = (
    content: Buffer,
    {
      kind = "map",
      name = "map.png",
      gm = ada,
    }: { kind?: ImageKind; name?: string; gm?: typeof ada } = {},
  ) => {
    const query = new URLSearchParams({ kind, name });
    const target = `/api/campaigns/${gm.ref.campaignId}/images?${query.toString()}`;
    const { sent, answer } = send(port, "POST", target, gm.cookie);
    sent.end(content);
    return answer;
  };
  const uploadWell = async (...args: Parameters<typeof upload>): Promise<Image> => {
    const answer = await upload(...args);
    expect(answer.status, answer.content.toString()).toBe(201);
    return imageResponseSchema.parse(answer.json()).image;
  };
  const load = (id: string, gm = ada, headers = {}, campaignId = gm.ref.campaignId) =>
    send(port, "GET", `/api/campaigns/${campaignId}/images/${id}`, gm.cookie, headers);
  const get = (...args: Parameters<typeof load>) => {
    const { sent, answer } = load(...args);
    sent.end();
    return answer;
  };
  const fileOf = ({ id }: { id: string }) => path.join(folder, id);
  return { port, close, dataDir, folder, database, ada, bob, upload, uploadWell, get, fileOf };
}

/** Nothing of a refused upload remains, neither on the disk nor in the database. */
function expectNothing({ folder, database }: { folder: string; database: Database }) {
  expect(readdirSync(folder)).toEqual([]);
  expect(database.prepare("SELECT * FROM images").all()).toEqual([]);
}

function hideLog() {
  const lines: string[] = [];
  const keep = (text: string | Uint8Array) => lines.push(String(text)) > 0;
  const spies = [process.stdout, process.stderr].map((stream) =>
    vi.spyOn(stream, "write").mockImplementation(keep),
  );
  onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));
  return lines;
}

const near = (color: readonly number[]) =>
  color.map((value) => expect.closeTo(value, -1.1) as number);

// What is stored and served

describe("conversion", () => {
  const MIDDLES: [number, number][] = [[25, 25], [75, 25], [125, 25], [175, 25]]; // prettier-ignore

  test.each(["png", "jpeg", "webp"] as const)("a map from a %s file is served", async (format) => {
    const server = await startWithCampaigns();
    const content = await picture(400, 300).toFormat(format, { quality: 95 }).toBuffer();
    // The name says something else.
    const image = await server.uploadWell(content, { name: "The mill 8x6.gif" });
    expect(image).toMatchObject({
      campaignId: "ada-campaign",
      kind: "map",
      format: "jpeg",
      name: "The mill 8x6.gif",
      width: 400,
      height: 300,
    });
    const answer = await server.get(image.id);
    expect(answer.status).toBe(200);
    expect(answer.headers).toMatchObject({
      "content-type": "image/jpeg",
      "content-length": String(image.bytes),
      "x-content-type-options": "nosniff",
      "cache-control": "private, no-cache",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
      "cross-origin-resource-policy": "same-origin",
      vary: "Cookie",
      etag: `"${image.id}"`,
    });
    expect(answer.content.equals(readFileSync(server.fileOf(image)))).toBe(true);
    expect(answer.content.equals(content)).toBe(false);
    expect(await colorsAt(server.fileOf(image), MIDDLES)).toEqual(COLORS.map(near));
    expect(readdirSync(server.folder)).toEqual([image.id]);
  });

  test("a photo is turned, and says nothing of where it was taken", async () => {
    const server = await startWithCampaigns();
    const photo = await phonePhoto(400, 300);
    expect(photo.toString("latin1")).toContain("SECRET-CAMERA");
    for (const kind of ["map", "token"] as const) {
      const image = await server.uploadWell(photo, { kind });
      expect(image).toMatchObject({ width: 300, height: 400 });
      const file = server.fileOf(image);
      const { exif, icc, xmp, iptc, orientation } = await sharp(file).metadata();
      expect({ exif, icc, xmp, iptc, orientation }).toEqual({});
      expect(readFileSync(file, "latin1")).not.toMatch(/SECRET|Exif/);
      // What was at the top left is now at the top right.
      expect(await colorsAt(file, [[275, 25]])).toEqual([near(COLORS[0])]);
    }
  });

  test("colors become sRGB, whatever they were", async () => {
    const server = await startWithCampaigns();
    const files = {
      "a wide profile": await picture(200, 100).withIccProfile("p3").png().toBuffer(),
      CMYK: await picture(200, 100).toColourspace("cmyk").withIccProfile("cmyk").jpeg({ quality: 95 }).toBuffer(), // prettier-ignore
      "16 bits": await picture(200, 100).toColourspace("rgb16").png().toBuffer(),
    };
    for (const [name, content] of Object.entries(files)) {
      const image = await server.uploadWell(content);
      const file = server.fileOf(image);
      const { space, depth, channels, icc } = await sharp(file).metadata();
      expect({ space, depth, channels, icc }, name).toEqual({
        space: "srgb",
        depth: "uchar",
        channels: 3,
      });
      const colors = await colorsAt(file, MIDDLES);
      // CMYK cannot hold the most vivid colors.
      if (name !== "CMYK") expect(colors, name).toEqual(COLORS.map(near));
      else {
        for (const [index, color] of COLORS.entries()) {
          const distance = Math.hypot(
            ...color.map((value, i) => value - (colors[index]?.[i] ?? 0)),
          );
          expect(distance, `${name} ${index}`).toBeLessThan(70);
        }
      }
    }
  });

  test("a token image becomes small and keeps its transparency, a map has none", async () => {
    const server = await startWithCampaigns();
    const half = await picture(1200, 800, 4)
      .composite([
        {
          input: Buffer.alloc(600 * 800 * 4, 255),
          raw: { width: 600, height: 800, channels: 4 },
          left: 0,
          top: 0,
          blend: "dest-out",
        },
      ])
      .png()
      .toBuffer();
    const token = await server.uploadWell(half, { kind: "token" });
    expect(token).toMatchObject({ kind: "token", format: "webp", width: 512, height: 341 });
    const answer = await server.get(token.id);
    expect(answer.headers["content-type"]).toBe("image/webp");
    const [left, right] = await colorsAt(server.fileOf(token), [[100, 100], [400, 100]]); // prettier-ignore
    expect([left?.[3], right?.[3]]).toEqual([0, 255]);

    const map = await server.uploadWell(half);
    expect(map).toMatchObject({ width: 1200, height: 800 });
    const [background] = await colorsAt(server.fileOf(map), [[100, 100]]);
    expect(background).toEqual(near([0x15, 0x12, 0x0f]));
  });

  test("small images are not enlarged", async () => {
    const server = await startWithCampaigns();
    const dot = await picture(1, 1).png().toBuffer();
    for (const kind of ["map", "token"] as const) {
      expect(await server.uploadWell(dot, { kind })).toMatchObject({ width: 1, height: 1 });
    }
  });

  test("nothing added after the end of the image is served", async () => {
    const server = await startWithCampaigns();
    const html = "<html><script>alert(document.cookie)</script></html>";
    const zip = gzipSync("archive").toString("latin1");
    const tail = Buffer.from(`${html}PK\x03\x04${zip}`, "latin1");
    for (const format of ["png", "jpeg", "webp"] as const) {
      const content = Buffer.concat([await picture(100, 100).toFormat(format).toBuffer(), tail]);
      const image = await server.uploadWell(content, { name: "page.html" });
      const answer = await server.get(image.id);
      expect(answer.headers["content-type"]).toBe("image/jpeg");
      const served = answer.content.toString("latin1");
      expect(served).not.toContain("script");
      expect(served).not.toContain("PK\x03\x04");
      expect(served.startsWith("\xff\xd8\xff") && served.endsWith("\xff\xd9")).toBe(true);
    }
  });
});

// Files that are refused

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script/></svg>';

test.each<[string, () => Buffer | Promise<Buffer>]>([
  ["an empty file", () => Buffer.alloc(0)],
  ["one byte", () => Buffer.from([0xff])],
  ["text", () => Buffer.from("Not an image")],
  ["an SVG", () => Buffer.from(SVG)],
  ["an SVG after a declaration", () => Buffer.from(`<?xml version="1.0"?>\n${SVG}`)],
  ["a compressed SVG", () => gzipSync(SVG)],
  ["a GIF", () => picture(20, 20).gif().toBuffer()],
  ["a TIFF", () => picture(20, 20).tiff().toBuffer()],
  ["an AVIF", () => picture(20, 20).avif().toBuffer()],
  ["a PDF", () => Buffer.from("%PDF-1.4\n%%EOF")],
  ["a RIFF that is not a WebP", () => Buffer.from("RIFF\x10\0\0\0WAVEfmt ")],
  [
    "a PNG with thousands of parts before its pixels",
    () =>
      pngFile(9, 9, undefined, Array<Buffer>(5_000).fill(pngChunk("tEXt", Buffer.from("a\0b")))),
  ],
])("%s is not an image, even if it is called map.png", async (_, make) => {
  const server = await startWithCampaigns();
  const answer = await server.upload(await make());
  expect(answer.status).toBe(415);
  expect(answer.json()).toEqual({ error: { code: "unsupported_image", params: {} } });
  expectNothing(server);
});

test.each([
  ["PNG", animatedPng],
  ["WebP", animatedWebp],
])("an animated %s is refused", async (_, make) => {
  const server = await startWithCampaigns();
  const content = await make();
  // It is a real image for a program that does not look for the animation.
  const file = path.join(temporaryFolder(), "animation");
  writeFileSync(file, content);
  expect(await sharp(file).metadata()).toMatchObject({ width: 60, height: 40 });
  const answer = await server.upload(content, { kind: "token" });
  expect(answer.status).toBe(415);
  expect(answer.json()).toEqual({ error: { code: "animated_image", params: {} } });
  expectNothing(server);
});

test.each<[string, () => Buffer | Promise<Buffer>]>([
  ["only the signature of a PNG", () => pngFile(9, 9).subarray(0, 8)],
  ["a PNG cut in its header", () => pngFile(9, 9).subarray(0, 20)],
  ["a PNG with less pixels than it says", () => pngFile(900, 900, Buffer.alloc(901 * 400))],
  ["a PNG without pixels", () => Buffer.concat([pngFile(9, 9).subarray(0, 33), pngChunk("IEND")])],
  ["a PNG of 0 x 0", () => pngFile(0, 0)],
  ["a PNG with a negative side", () => pngFile(0xffffffff, 10, Buffer.alloc(100))],
  ...(["png", "jpeg", "webp"] as const).map((format): [string, () => Promise<Buffer>] => [
    `a ${format} cut in the middle`,
    async () => {
      const content = await picture(600, 400).toFormat(format).toBuffer();
      return content.subarray(0, Math.floor(content.length / 2));
    },
  ]),
])("%s is damaged", async (_, make) => {
  const server = await startWithCampaigns();
  const lines = hideLog();
  const answer = await server.upload(await make(), { name: "secret name.png" });
  expect(answer.json()).toEqual({ error: { code: "damaged_image", params: {} } });
  expect(answer.status).toBe(422);
  expectNothing(server);
  expect(lines.join("")).toContain("cannot be decoded");
  expect(lines.join("")).not.toContain("secret name");
});

describe("too many pixels", () => {
  const LIMITS = {
    map: { maxSide: 16_384, maxMegapixels: 50 },
    token: { maxSide: 16_384, maxMegapixels: 50 },
  };

  test.each<[ImageKind, number, number]>([
    ["map", 16_385, 1],
    ["map", 1, 16_385],
    ["map", 10_000, 5_001],
    ["map", 1_000_000, 1_000_000],
    ["map", 2 ** 31 - 1, 2 ** 31 - 1],
    ["token", 16_385, 10],
    ["token", 10_000, 5_001],
  ])("for a %s of %i x %i, read from the header", async (kind, width, height) => {
    const server = await startWithCampaigns();
    hideLog();
    // There are no such pixels: decoding it would say that it is damaged.
    const answer = await server.upload(pngFile(width, height, Buffer.alloc(10)), { kind });
    // Beyond what the format itself can hold, libpng does not even give the size.
    const isReadable = Math.max(width, height) <= 1_000_000;
    expect(answer.json()).toEqual({
      error: isReadable
        ? { code: "image_too_large", params: { width, height, ...LIMITS[kind] } }
        : { code: "damaged_image", params: {} },
    });
    expect(answer.status).toBe(422);
    expectNothing(server);
  });

  test("an image at the limit is converted", async () => {
    const server = await startWithCampaigns();
    const strip = await server.uploadWell(pngFile(16_384, 1));
    expect(strip).toMatchObject({ width: 16_384, height: 1 });
    // A file of 50 kB with 50 megapixels inside.
    const wide = pngFile(10_000, 5_000);
    expect(wide.length).toBeLessThan(200_000);
    expect(await server.uploadWell(wide)).toMatchObject({ width: 10_000, height: 5_000 });
  }, 30_000);

  test("compressed data much larger than the image is not expanded", async () => {
    const server = await startWithCampaigns();
    hideLog();
    const zeros = Buffer.alloc(400_000_000);
    const bombs = [
      pngFile(20, 20, zeros),
      pngFile(20, 20, undefined, [
        pngChunk("zTXt", Buffer.concat([Buffer.from("a\0\0"), deflateSync(zeros)])),
      ]),
      pngFile(20, 20, undefined, [
        pngChunk("iCCP", Buffer.concat([Buffer.from("a\0\0"), deflateSync(zeros)])),
      ]),
    ];
    const before = process.memoryUsage().rss;
    let highest = 0;
    const timer = setInterval(() => (highest = Math.max(highest, process.memoryUsage().rss)), 5);
    for (const bomb of bombs) {
      const answer = await server.upload(bomb);
      // Whether the image in it can be used or not, the server goes on.
      expect([201, 422]).toContain(answer.status);
    }
    clearInterval(timer);
    expect(highest - before).toBeLessThan(200_000_000);
  }, 30_000);
});

test("a file that would take long is refused before decoding it", async () => {
  const server = await startWithCampaigns();
  // Empty or not, other data that looks like scans does not count.
  const segment = Buffer.alloc(60_000, Buffer.from([0xff, 0xda]));
  const extra = Buffer.concat([Buffer.from([0xff, 0xe1, 0xea, 0x62]), segment]);
  const fine = jpegWithScans(300, 200, 100);
  const padded = Buffer.concat([fine.subarray(0, 2), extra, fine.subarray(2), segment]);
  for (const content of [fine, padded]) {
    expect(await server.uploadWell(content)).toMatchObject({ width: 300, height: 200 });
  }
  // A marker that decoders ignore hides nothing.
  expect(await server.uploadWell(jpegWithScans(300, 200, 50, true))).toMatchObject({ width: 300 });
  const texts = (count: number) =>
    pngFile(9, 9, undefined, Array<Buffer>(count).fill(pngChunk("zTXt", Buffer.from("a\0\0"))));
  await server.uploadWell(texts(50));
  for (const slow of [
    jpegWithScans(300, 200, 101),
    jpegWithScans(300, 200, 200, true),
    texts(51),
  ]) {
    const answer = await server.upload(slow);
    expect(answer.json()).toEqual({ error: { code: "damaged_image", params: {} } });
  }
  // Cut in every place where the count could read beyond the end.
  hideLog();
  for (let cut = 1; cut < 8; cut++) {
    expect((await server.upload(fine.subarray(0, -cut))).status).toBeLessThan(500);
    expect((await server.upload(padded.subarray(0, 2 + cut))).status).toBeLessThan(500);
  }
});

test("users take turns, so that many files of one do not stop the others", async () => {
  const folder = temporaryFolder();
  const large = path.join(folder, "large");
  const small = path.join(folder, "small");
  writeFileSync(large, pngFile(2_000, 2_000));
  writeFileSync(small, pngFile(9, 9));
  const order: string[] = [];
  const convert = (userId: string, file: string) =>
    convertImage(file, "map", userId).then(() => order.push(userId));
  await Promise.all([
    convert("ada", large),
    convert("ada", small),
    convert("ada", small),
    convert("bob", small),
    convert("bob", small),
    convert("eve", small),
  ]);
  expect(order).toEqual(["ada", "ada", "bob", "eve", "ada", "bob"]);
});

test("a map that would be huge once converted has less detail", async () => {
  const [width, height] = [7_000, 6_000];
  // The same noise in every row, each time from another point: a small PNG, but not a small JPEG.
  const row = randomBytes(width * 3);
  const noise = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y++) {
    const from = ((y * 7_919) % width) * 3;
    row.copy(noise, y * row.length, from);
    row.copy(noise, (y + 1) * row.length - from, 0, from);
  }
  const file = path.join(temporaryFolder(), "noise");
  await sharp(noise, { raw: { width, height, channels: 3 } })
    .png()
    .toFile(file);
  expect(statSync(file).size).toBeLessThan(20_000_000);
  const conversion = await convertImage(file, "map", "ada");
  expect(conversion).toMatchObject({ ok: true, width: 7_000, height: 6_000 });
  expect(conversion.ok && conversion.data.length).toBeLessThan(50_000_000);
}, 60_000);

// Receiving

describe("receiving", () => {
  const LIMIT = 20_000_000;
  const tooLarge = { error: { code: "file_too_large", params: { maxMegabytes: 20 } } };
  const open = (
    { port, ada }: Awaited<ReturnType<typeof startWithCampaigns>>,
    headers: Record<string, string>,
  ) =>
    send(port, "POST", `/api/campaigns/${ada.ref.campaignId}/images?kind=token`, ada.cookie, headers); // prettier-ignore

  test("a file that declares to be too large is refused at once", async () => {
    const server = await startWithCampaigns();
    const { sent, answer } = open(server, { "Content-Length": String(LIMIT + 1) });
    sent.write("x");
    const { status, json } = await answer;
    expect(status).toBe(413);
    expect(json()).toEqual(tooLarge);
    expectNothing(server);
    sent.on("error", () => {});
    sent.destroy();
  });

  test("a file that does not say its size is refused at the limit, and the answer arrives", async () => {
    const server = await startWithCampaigns();
    const { sent, answer } = open(server, {
      "Transfer-Encoding": "chunked",
      // Like a browser. Otherwise the connection would close after the answer.
      Connection: "keep-alive",
    });
    const chunk = Buffer.alloc(1_000_000);
    let written = 0;
    let answered = false;
    void answer.then(() => (answered = true));
    for (; written < 200_000_000 && !answered; written += chunk.length) {
      if (!sent.write(chunk)) await Promise.race([once(sent, "drain"), answer]);
      const files = readdirSync(server.folder).map((name) => path.join(server.folder, name));
      for (const file of files) {
        // It can disappear between the two calls.
        const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
        expect(size).toBeLessThanOrEqual(LIMIT);
      }
    }
    sent.end();
    const { status, json } = await answer;
    expect(status).toBe(413);
    expect(json()).toEqual(tooLarge);
    expect(written).toBeGreaterThanOrEqual(LIMIT);
    expect(written).toBeLessThan(200_000_000);
    expectNothing(server);
    sent.on("error", () => {});
    sent.destroy();
  });

  test.each(["Content-Length", "Transfer-Encoding"])(
    "who sends a whole file that is too large still gets the answer, with %s",
    async (header) => {
      const server = await startWithCampaigns();
      const content = Buffer.alloc(3 * LIMIT);
      const size = header === "Content-Length" ? String(content.length) : "chunked";
      const { sent, answer } = open(server, { [header]: size, Connection: "keep-alive" });
      sent.end(content);
      // All of it was accepted by the server, which did not cut the connection.
      await once(sent, "finish");
      expect((await answer).json()).toEqual(tooLarge);
      expectNothing(server);
    },
  );

  test("who sends a file when the disk is full gets the answer, not a cut connection", async () => {
    const server = await startWithCampaigns();
    hideLog();
    const handle = await openFile(path.join(server.dataDir, "lucerna.db"));
    const prototype = Object.getPrototypeOf(handle) as typeof handle;
    await handle.close();
    const spy = vi
      .spyOn(prototype, "writeFile")
      .mockRejectedValue(
        Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }),
      );
    onTestFinished(() => spy.mockRestore());
    const headers = { "Content-Length": String(LIMIT), Connection: "keep-alive" };
    const { sent, answer } = open(server, headers);
    sent.end(Buffer.alloc(LIMIT));
    await once(sent, "finish");
    expect((await answer).status).toBe(507);
    expectNothing(server);
  });

  test("an interrupted upload leaves nothing", async () => {
    const server = await startWithCampaigns();
    const errors = hideLog();
    const { sent, answer } = open(server, { "Content-Length": "1000000" });
    sent.write(Buffer.alloc(500_000));
    await vi.waitFor(() => expect(statSync(path.join(server.folder, readdirSync(server.folder)[0]!)).size).toBe(500_000)); // prettier-ignore
    sent.destroy();
    await expect(answer).rejects.toThrow();
    await vi.waitFor(() => expectNothing(server));
    expect(errors).toEqual([]);
    // The place of the interrupted one is free again.
    for (let i = 0; i < 10; i++) await server.uploadWell(pngFile(9, 9));
  });

  test("the uploads of one user at the same time are limited, and others can go on", async () => {
    const server = await startWithCampaigns();
    const waiting = Array.from({ length: 8 }, () => open(server, { "Content-Length": "100" }));
    for (const { sent, answer } of waiting) {
      answer.catch(() => {});
      sent.write("x");
    }
    await vi.waitFor(() => expect(readdirSync(server.folder)).toHaveLength(8));
    const refused = await server.upload(pngFile(9, 9));
    expect(refused.status).toBe(429);
    expect(refused.headers["retry-after"]).toBe("10");
    await server.uploadWell(pngFile(9, 9), { gm: server.bob });
    for (const { sent } of waiting) sent.destroy();
    await vi.waitFor(() => expect(readdirSync(server.folder)).toHaveLength(1));
    await server.uploadWell(pngFile(9, 9));
  });

  test("files uploaded together are all converted", async () => {
    const server = await startWithCampaigns();
    hideLog();
    const files = [100, 200, 300, 400].map((width) => pngFile(width, 50));
    const images = await Promise.all([
      ...files.map((file) => server.uploadWell(file)),
      // One that fails does not stop those after it.
      server.upload(pngFile(9, 9).subarray(0, 20)),
      server.uploadWell(pngFile(500, 50)),
    ]);
    expect(images.map((image) => ("width" in image ? image.width : image.status))).toEqual([
      100, 200, 300, 400, 422, 500,
    ]);
    expect(readdirSync(server.folder)).toHaveLength(5);
  });

  test("the kind is required", async () => {
    const server = await startWithCampaigns();
    const target = `/api/campaigns/${server.ada.ref.campaignId}/images`;
    for (const query of ["", "?kind=", "?kind=video", "?kind=map&path=../x"]) {
      const { sent, answer } = send(server.port, "POST", target + query, server.ada.cookie);
      sent.end(pngFile(9, 9));
      expect((await answer).status, query).toBe(400);
    }
    expectNothing(server);
  });

  test("a campaign of someone else is like a missing one, before the file is read", async () => {
    const server = await startWithCampaigns();
    const gm = (campaignId: string) => ({ ...server.ada, ref: { ownerId: "ada", campaignId } });
    for (const id of ["bob-campaign", "missing"]) {
      const answer = await server.upload(Buffer.from("not an image"), { gm: gm(id) });
      expect(answer.status).toBe(404);
      expect(answer.json()).toEqual({
        error: { code: "not_found", params: { of: "campaign", id } },
      });
    }
    expectNothing(server);
  });

  test("what changes while a file is being sent counts", async () => {
    const server = await startWithCampaigns();
    const { database, ada, bob } = server;
    const content = pngFile(9, 9);
    const begin = async (gm: typeof ada) => {
      const target = `/api/campaigns/${gm.ref.campaignId}/images?kind=map`;
      const headers = { "Content-Length": String(content.length) };
      const { sent, answer } = send(server.port, "POST", target, gm.cookie, headers);
      const count = readdirSync(server.folder).length;
      sent.write(content.subarray(0, 10));
      await vi.waitFor(() => expect(readdirSync(server.folder)).toHaveLength(count + 1));
      return () => {
        sent.end(content.subarray(10));
        return answer;
      };
    };
    const finishAda = await begin(ada);
    const finishBob = await begin(bob);
    deleteCampaign(database, ada.ref);
    updateUser(database, "bob", (current) => ({ ...current, disabled: true }));
    expect((await finishAda()).status).toBe(404);
    expect((await finishBob()).status).toBe(401);
    expectNothing(server);
  });
});

// Names

test.each([
  ["Mill 33x20.png", "Mill 33x20.png"],
  ["../../etc/passwd", "passwd"],
  ["C:\\maps\\mill.png", "mill.png"],
  ["/", ""],
  ["a\0b\r\nc\x1b[31m\u2028d.png", "abc[31m d.png"],
  ["\u202egnp.exe", "gnp.exe"],
  ["  a \u00a0\u3000 b  ", "a b"],
  ["Citt\u00e0 \u{1f409}.png", "Citt\u00e0 \u{1f409}.png"],
  ["\ud83d.png", ".png"],
  ["<img src=x onerror=alert(1)>", "<img src=x onerror=alert(1)>"],
  ["x".repeat(10_000), "x".repeat(255)],
  [`${"x".repeat(254)}\u{1f409}`, "x".repeat(254)],
])("the name %j becomes %j", (name, expected) => {
  expect(cleanFileName(name)).toBe(expected);
});

test("the name never reaches the disk, and an upload without one works", async () => {
  const server = await startWithCampaigns();
  for (const name of ["../../../evil.png", "a/b\0c.png", "x".repeat(10_000), "", "%zz"]) {
    const { id } = await server.uploadWell(pngFile(9, 9), { name });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(existsSync(server.fileOf({ id }))).toBe(true);
  }
  expect(readdirSync(server.folder).every((name) => /^[0-9a-f-]{36}$/.test(name))).toBe(true);
  const top = readdirSync(server.dataDir).filter((name) => !name.startsWith("lucerna.db"));
  expect(top).toEqual(["images"]);
});

// Access

describe("access", () => {
  test("an image is only for the owner of its campaign, and asks for the session each time", async () => {
    const server = await startWithCampaigns();
    const { ada, bob, database, get } = server;
    const { id } = await server.uploadWell(pngFile(9, 9));
    const missing = {
      status: 404,
      body: { error: { code: "not_found", params: { of: "file", id } } },
    };
    const summary = async (answer: ReturnType<typeof get>) => {
      const { status, json } = await answer;
      return { status, body: json() };
    };
    // Through the campaign of its owner, and through one's own.
    expect(await summary(get(id, bob, {}, ada.ref.campaignId))).toEqual(missing);
    expect(await summary(get(id, bob))).toEqual(missing);
    expect(await summary(get(id, ada, {}, bob.ref.campaignId))).toEqual(missing);
    expect(await summary(get(id, ada, {}, "missing"))).toEqual(missing);
    for (const other of ["missing", randomUUID(), `${id}0`]) {
      expect((await get(other)).status).toBe(404);
    }

    const again = { "If-None-Match": `"${id}"` };
    // Knowing its tag does not help.
    expect((await get(id, bob, again, ada.ref.campaignId)).status).toBe(404);
    const unchanged = await get(id, ada, again);
    expect(unchanged).toMatchObject({
      status: 304,
      headers: { "cache-control": "private, no-cache", etag: `"${id}"` },
    });
    expect(unchanged.content).toHaveLength(0);

    database.prepare("DELETE FROM logins WHERE user_id = 'ada'").run();
    for (const headers of [{}, again]) {
      const answer = await get(id, ada, headers);
      expect(answer.status).toBe(401);
      expect(answer.headers["cache-control"]).toBe("no-store");
    }
  });

  test.each(["..%2flucerna.db", "..", "%2e%2e", "a%00", "a.part"])(
    "the path %s does not exist",
    async (id) => {
      const server = await startWithCampaigns();
      expect((await server.get(id)).status).toBe(404);
    },
  );

  test("an image whose file is missing is like a missing one, and the log says it", async () => {
    const server = await startWithCampaigns();
    const image = await server.uploadWell(pngFile(9, 9));
    rmSync(server.fileOf(image));
    const lines = hideLog();
    expect((await server.get(image.id)).status).toBe(404);
    expect(lines.join("")).toContain("The file of an image is missing");
  });

  test("a download that the browser stops closes the file, and the server goes on", async () => {
    const server = await startWithCampaigns();
    const noise = Buffer.alloc(3000 * 2000 * 3, 1).map((_, i) => (i * 7919) % 251);
    const content = await sharp(noise, { raw: { width: 3000, height: 2000, channels: 3 } })
      .png({ compressionLevel: 1 })
      .toBuffer();
    const image = await server.uploadWell(content);
    expect(image.bytes).toBeGreaterThan(2_000_000);
    const lines = hideLog();
    const target = `/api/campaigns/${server.ada.ref.campaignId}/images/${image.id}`;
    for (let i = 0; i < 5; i++) {
      const sent = request({ host: "127.0.0.1", port: server.port, path: target, agent: false, headers: { Cookie: server.ada.cookie } }); // prettier-ignore
      sent.end();
      const [response] = (await once(sent, "response")) as [NodeJS.ReadableStream];
      response.on("error", () => {});
      await once(response, "readable");
      sent.destroy();
    }
    if (process.platform === "linux") {
      const descriptors = () =>
        readdirSync("/proc/self/fd").filter((fd) => {
          try {
            return readFileSync(`/proc/self/fdinfo/${fd}`) && statSync(`/proc/self/fd/${fd}`).ino === statSync(server.fileOf(image)).ino; // prettier-ignore
          } catch {
            return false;
          }
        });
      await vi.waitFor(() => expect(descriptors()).toEqual([]));
    }
    expect((await server.get(image.id)).content).toHaveLength(image.bytes);
    expect(lines).toEqual([]);
  });
});

// The players' screen

test("the players' screen loads only what its view names", () => {
  const database = openDatabase(temporaryFolder());
  onTestFinished(() => void database.close());
  const ref: CampaignRef = { ownerId: "ada", campaignId: "c1" };
  const other: CampaignRef = { ownerId: "ada", campaignId: "c2" };
  createUser(database, user("ada"));
  createFullCampaign(database, ref);
  createFullCampaign(database, other);
  // The general tips of the second campaign changed the first too.
  const { revision } = loadGameState(database, ref);
  const add = (owner = ref) => createImage(database, owner, record(owner)).id;
  const [shown, next, active, inactive, hidden, foreign] = [add(), add(), add(), add(), add(), add(other)]; // prettier-ignore
  const withImages = (id: string, images: [string, string]) => ({
    ...creature("c1", id),
    appearances: images.map((imageId, index) => ({
      id: `a${index + 1}`,
      name: "Look",
      imageId,
    })),
  });
  const sceneWith = (id: string, fileId: string) => ({
    ...scene("c1", id),
    image: { fileId, width: 1000, height: 800 },
  });
  const { state } = loadGameState(database, ref);
  saveChanges(database, ref, revision, {
    // Which files depend on what is in sight is in vision.test.ts.
    session: { ...state.session, visionMode: "everything" },
    scenes: [sceneWith("s1", shown), sceneWith("s2", next)],
    creatures: [withImages("k1", [active, inactive]), withImages("k2", [hidden, hidden])],
    tokens: state.tokens
      .filter(({ id }) => id === "s1-k2")
      .map((token) => ({ ...token, hidden: true })),
  });
  const viewNow = () => playersView(loadGameState(database, ref).state);
  const allowed = (view: PlayersView, owner = ref) =>
    [shown, next, active, inactive, hidden, foreign].filter((id) =>
      findPlayersImage(database, owner, view, id),
    );
  expect(allowed(viewNow())).toEqual([shown, active]);
  expect(findPlayersImage(database, ref, viewNow(), "missing")).toBeUndefined();
  // Even if the view named it, the image of another campaign is not there.
  const forged = JSON.parse(JSON.stringify(viewNow()).replace(shown, foreign)) as PlayersView;
  expect(allowed(forged)).toEqual([active]);

  const { session } = loadGameState(database, ref).state;
  saveChanges(database, ref, revision + 1, { session: { ...session, curtain: { lowered: true, imageId: next } } }); // prettier-ignore
  // The illustration, and the map behind the curtain without its tokens.
  expect(allowed(viewNow())).toEqual([shown, next]);
});

const record = (ref: CampaignRef, id: string = randomUUID()): Image => ({
  id,
  campaignId: ref.campaignId,
  kind: "map",
  format: "jpeg",
  name: "map.png",
  width: 1000,
  height: 800,
  bytes: 10,
});

test("the answer with an image can be made for any route", async () => {
  const server = await startWithCampaigns();
  const image = await server.uploadWell(pngFile(9, 9));
  const ask = { headers: { "if-none-match": `W/"${image.id}"` } };
  expect(imageAnswer(server.folder, image, ask as never)).toMatchObject({ status: 304 });
});

// Commands

test("a command can use only the images of its campaign", async () => {
  const server = await startWithCampaigns();
  const { database, ada, bob } = server;
  const own = await server.uploadWell(pngFile(500, 400));
  const foreign = await server.uploadWell(pngFile(500, 400), { gm: bob });
  const { state } = loadGameState(database, ada.ref);
  const { scene: shown, exploration, ...rest } = state;
  const table = {
    ...state,
    scenes: shown ? [shown] : [],
    explorations: exploration ? [exploration] : [],
    monsterTemplates: [],
  };
  expect(rest.campaign.id).toBe(ada.ref.campaignId);
  const create = (imageId: string) =>
    applyCommand(
      table,
      {
        type: "create_scene",
        requestId: "r",
        name: "New",
        imageId,
        grid: { size: 100, offsetX: 0, offsetY: 0 },
      },
      { newId: randomUUID, findImage: (id) => findImage(database, ada.ref, id) },
    );
  expect(create(own.id)).toMatchObject({
    ok: true,
    changes: { scenes: [{ image: { fileId: own.id, width: 500, height: 400 } }] },
  });
  for (const id of [foreign.id, "missing"]) {
    expect(create(id)).toEqual({
      ok: false,
      error: { code: "not_found", params: { of: "file", id } },
    });
  }
});

// Cleaning

describe("cleaning", () => {
  test("deleting a campaign deletes its images only", async () => {
    const server = await startWithCampaigns();
    const { ada, bob } = server;
    const own = [
      await server.uploadWell(pngFile(9, 9)),
      await server.uploadWell(pngFile(9, 9), { kind: "token" }),
    ];
    const other = await server.uploadWell(pngFile(9, 9), { gm: bob });
    const { sent, answer } = send(server.port, "DELETE", `/api/campaigns/${ada.ref.campaignId}`, ada.cookie); // prettier-ignore
    sent.end();
    expect((await answer).status).toBe(204);
    expect(readdirSync(server.folder)).toEqual([other.id]);
    for (const { id } of own) expect((await server.get(id)).status).toBe(404);
    expect((await server.get(other.id, bob)).status).toBe(200);
  });

  /** Puts the image in one of the places that can refer to it. */
  const PLACES: Record<string, (database: Database, ref: CampaignRef, id: string) => void> = {
    "a scene": (database, ref, fileId) => {
      const image = { fileId, width: 1000, height: 800 };
      saveChanges(database, ref, 1, { scenes: [{ ...scene(ref.campaignId, "s2"), image }] });
    },
    "a video of an effect": (database, ref, fileId) => {
      const effect = {
        id: "v1",
        type: "animation" as const,
        position: [10, 10] as [number, number],
        shape: { type: "circle" as const, radius: 4 },
        duration: { type: "until_removed" as const },
        source: { type: "video" as const, fileId },
      };
      saveChanges(database, ref, 1, {
        scenes: [{ ...scene(ref.campaignId, "s2"), effects: [effect] }],
      });
    },
    "an appearance that is not active": (database, ref, imageId) => {
      const base = creature(ref.campaignId, "k1");
      const appearances = [...base.appearances, { id: "a2", name: "Other", imageId }];
      saveChanges(database, ref, 1, { creatures: [{ ...base, appearances }] });
    },
    "a template": (database, ref, id) => {
      database
        .prepare(
          "UPDATE monster_templates SET data = replace(data, 'portrait', ?) WHERE campaign_id = ?",
        ) // prettier-ignore
        .run(id, ref.campaignId);
    },
    "the curtain": (database, ref, imageId) => {
      const { session } = loadGameState(database, ref).state;
      saveChanges(database, ref, 1, { session: { ...session, curtain: { lowered: false, imageId } } }); // prettier-ignore
    },
    "a damaged scene": (database, ref, id) => {
      database.pragma("ignore_check_constraints = ON");
      database
        .prepare("UPDATE scenes SET data = ? WHERE id = 's2' AND campaign_id = ?")
        .run(`{"image":{"fileId":"${id}`, ref.campaignId);
      database.pragma("ignore_check_constraints = OFF");
    },
  };

  test.each(Object.entries(PLACES))("an image used by %s stays", async (_, use) => {
    const server = await startWithCampaigns();
    const { database, folder, ada } = server;
    const used = await server.uploadWell(pngFile(9, 9));
    const unused = await server.uploadWell(pngFile(9, 9));
    use(database, ada.ref, used.id);
    const now = Date.now();
    await cleanImages(database, folder, now + DAY - 60_000);
    expect(readdirSync(folder).sort()).toEqual([used.id, unused.id].sort());
    await cleanImages(database, folder, now + DAY + 60_000);
    expect(readdirSync(folder)).toEqual([used.id]);
    await cleanImages(database, folder, now + 400 * DAY);
    expect((await server.get(used.id)).status).toBe(200);
    expect((await server.get(unused.id)).status).toBe(404);
  });

  test("an image that is no longer used stays for a day from then, and can be used again", async () => {
    const server = await startWithCampaigns();
    const { database, folder, ada } = server;
    const { id } = await server.uploadWell(pngFile(9, 9));
    const c = ada.ref.campaignId;
    const sceneWith = (fileId: string) => ({
      ...scene(c, "s2"),
      image: { fileId, width: 9, height: 9 },
      walls: [],
    });
    saveChanges(database, ada.ref, 1, { scenes: [sceneWith(id)] });
    const now = Date.now();
    const cleanAfter = (days: number) => cleanImages(database, folder, now + days * DAY);
    await cleanAfter(10);
    saveChanges(database, ada.ref, 2, { scenes: [sceneWith("map")] });
    await cleanAfter(20);
    await cleanAfter(20.9);
    saveChanges(database, ada.ref, 3, { scenes: [sceneWith(id)] });
    await cleanAfter(21.5);
    saveChanges(database, ada.ref, 4, { scenes: [sceneWith("map")] });
    await cleanAfter(30);
    expect(readdirSync(folder)).toEqual([id]);
    await cleanAfter(31);
    expect(readdirSync(folder)).toEqual([]);
    expect(findImage(database, ada.ref, id)).toBeUndefined();
  });

  test("the text of another campaign does not keep an image", async () => {
    const server = await startWithCampaigns();
    const { database, ada, bob } = server;
    const { id } = await server.uploadWell(pngFile(9, 9));
    PLACES["a scene"]?.(database, bob.ref, id);
    expect(releaseUnusedImages(database, Date.now() + 2 * DAY)).toEqual([id]);
    expect(findImage(database, ada.ref, id)).toBeUndefined();
  });

  test("a file that cannot be removed does not stop the deletion of its campaign", async () => {
    const server = await startWithCampaigns();
    const { ada } = server;
    const images = [];
    for (let i = 0; i < 3; i++) images.push(await server.uploadWell(pngFile(9, 9)));
    // A folder cannot be removed as a file.
    const stuck = server.fileOf(images[1]!);
    rmSync(stuck);
    mkdirSync(stuck);
    const lines = hideLog();
    const { sent, answer } = send(server.port, "DELETE", `/api/campaigns/${ada.ref.campaignId}`, ada.cookie); // prettier-ignore
    sent.end();
    expect((await answer).status).toBe(204);
    expect(readdirSync(server.folder)).toEqual([images[1]!.id]);
    expect(lines.join("")).toContain("was not removed");
  });

  test("files left by a crash go, and everything else stays", async () => {
    const server = await startWithCampaigns();
    const { database, folder, ada } = server;
    const { id } = await server.uploadWell(pngFile(9, 9));
    PLACES["a scene"]?.(database, ada.ref, id);
    const start = Date.parse(
      database.prepare<[], string>("SELECT created_at FROM installation").pluck().get() ?? "",
    );
    const write = (name: string, time: number) => {
      const file = path.join(folder, name);
      writeFileSync(file, "x");
      utimesSync(file, time / 1000, time / 1000);
      return name;
    };
    const old = start + 1_000;
    const now = start + 10 * DAY;
    write(randomUUID(), old);
    write(`${randomUUID()}.upload`, old);
    write(`${randomUUID()}.part`, now - DAY / 20);
    write(`${randomUUID()}.upload`, start - DAY);
    const kept = [
      id,
      write(randomUUID(), now - DAY / 2),
      write(`${randomUUID()}.upload`, now - 1_000),
      write("notes.txt", old),
      // Of another database, if this one was made by mistake.
      write(randomUUID(), start - DAY),
    ];
    await cleanImages(database, folder, now);
    expect(readdirSync(folder).sort()).toEqual(kept.sort());
  });

  test("a server that starts again cleans, and keeps what is used", async () => {
    const server = await startWithCampaigns();
    const { database, dataDir, folder, ada } = server;
    const used = await server.uploadWell(pngFile(9, 9));
    const unused = await server.uploadWell(pngFile(9, 9));
    PLACES["a scene"]?.(database, ada.ref, used.id);
    await server.close();
    database.prepare("UPDATE images SET unused_since = ?").run(Date.now() - 2 * DAY);
    hideLog();
    await start({ dataDir });
    await vi.waitFor(() => expect(readdirSync(folder)).toEqual([used.id]));
    expect(findImage(database, ada.ref, unused.id)).toBeUndefined();
  });

  test("when the record cannot be saved, the file goes", async () => {
    const server = await startWithCampaigns();
    hideLog();
    server.database.exec("CREATE TRIGGER no BEFORE INSERT ON images BEGIN SELECT RAISE(FAIL, 'full'); END"); // prettier-ignore
    expect((await server.upload(pngFile(9, 9))).status).toBe(500);
    expectNothing(server);
  });
});
