import { expect, test } from "vitest";
import { checkImageFile, sceneNameFrom } from "../src/gm/scenes/image-file.ts";

test.each([
  ["old_mill_[33x20]-night.png", "Old mill night"],
  ["Old Mill 33 x 20 (no grid) 70px.jpg", "Old Mill"],
  ["2024-05-12 Crypt 33×20.webp", "Crypt"],
  ["the crypt, level 2.PNG", "The crypt, level 2"],
  ["Crypt.final.png", "Crypt.final"],
  ["èze (1).png", "Èze (1)"],
  ["33x20.png", ""],
  ["__.png", ""],
  ["a\u202Eb\u0000c.png", "Abc"],
])("%s is called %j", (fileName, name) => {
  expect(sceneNameFrom(fileName)).toBe(name);
});

test("a long name is cut without breaking a character", () => {
  expect(sceneNameFrom(`${"🗺️".repeat(200)}x.png`).length).toBeLessThanOrEqual(100);
  expect(sceneNameFrom(`${"é".repeat(300)}.png`)).toHaveLength(50);
});

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const fileOf = (start: readonly number[] | string, size = 20) => {
  const bytes = new Uint8Array(size);
  bytes.set(typeof start === "string" ? new TextEncoder().encode(start) : start);
  return new File([bytes], "map.png");
};

test("the files that the server would refuse are known from their content and size", async () => {
  for (const start of [PNG, [0xff, 0xd8, 0xff, 0xe0], "RIFF1234WEBP"]) {
    expect(await checkImageFile(fileOf(start), "map")).toBeNull();
  }
  for (const start of ["<svg></svg>", "GIF89a", "RIFF1234WAVE", "x\nRIFF1234W"]) {
    expect(await checkImageFile(fileOf(start), "map")).toMatchObject({ code: "unsupported_image" });
  }
  expect(await checkImageFile(fileOf(PNG, 50_000_000), "map")).toBeNull();
  expect(await checkImageFile(fileOf(PNG, 50_000_001), "map")).toEqual({
    code: "file_too_large",
    params: { maxMegabytes: 50 },
  });
});
