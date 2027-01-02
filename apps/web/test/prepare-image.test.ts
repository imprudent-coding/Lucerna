import { afterEach, expect, test, vi } from "vitest";
import { prepareImage } from "../src/preview/prepare-image.ts";

afterEach(() => vi.unstubAllGlobals());

const close = vi.fn();
const decodeAs = (width: number, height: number) =>
  vi.stubGlobal("createImageBitmap", () => Promise.resolve({ width, height, close }));

test("a map keeps its pixels, in a copy of the file", async () => {
  decodeAs(6600, 4000);
  const file = new Blob(["map"], { type: "image/png" });
  const result = await prepareImage(file, "map");
  if (!result.ok) throw new Error(result.error.code);
  expect(result.value).toMatchObject({ width: 6600, height: 4000 });
  expect(result.value.source).not.toBe(file);
  expect(await result.value.source.text()).toBe("map");
  expect(close).toHaveBeenCalled();
});

test("a large picture of a token becomes small", async () => {
  decodeAs(2000, 1000);
  class Canvas {
    readonly width: number;
    readonly height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
    getContext = () => ({ drawImage: vi.fn() });
    convertToBlob = () => Promise.resolve(new Blob(["small"]));
  }
  vi.stubGlobal("OffscreenCanvas", Canvas);
  const result = await prepareImage(new Blob(["token"]), "token");
  expect(result).toMatchObject({ ok: true, value: { width: 512, height: 256 } });
});

test("an image that is too large or cannot be read is refused as on the server", async () => {
  decodeAs(10_000, 6000);
  expect(await prepareImage(new Blob(["map"]), "map")).toEqual({
    ok: false,
    error: {
      code: "image_too_large",
      params: { width: 10_000, height: 6000, maxSide: 16_384, maxMegapixels: 50 },
    },
  });
  vi.stubGlobal("createImageBitmap", () => Promise.reject(new Error("bad")));
  expect(await prepareImage(new Blob(["?"]), "map")).toMatchObject({
    error: { code: "damaged_image" },
  });
});
