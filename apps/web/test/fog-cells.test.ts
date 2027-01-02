import { expect, test } from "vitest";
import { toCellPixels } from "../src/rendering/fog-cells.ts";

/** Red and green of each pixel. */
const channels = (pixels: Uint8Array) =>
  Array.from({ length: pixels.length / 4 }, (_, i) => [pixels[4 * i], pixels[4 * i + 1]]);

test("a pixel for each cell, from the highest bit, with the rows one after the other", () => {
  const { cellSize, width, height, pixels } = toCellPixels({
    cellSize: 7,
    columns: 3,
    rows: 3,
    explored: new Uint8Array([0b10000001, 0b10000000]),
    covered: new Uint8Array([0b01000001, 0b00000000]),
  });
  expect([cellSize, width, height]).toEqual([7, 3, 3]);
  const nothing = [0, 255];
  expect(channels(pixels)).toEqual([
    [255, 255], [0, 0], nothing,
    nothing, nothing, nothing,
    nothing, [255, 0], [255, 255],
  ]); // prettier-ignore
});

test("without masks nothing is explored and nothing is covered", () => {
  expect(channels(toCellPixels(null).pixels)).toEqual([[0, 255]]);
  const cells = { cellSize: 1, columns: 2, rows: 1, explored: new Uint8Array([0b01000000]) };
  expect(channels(toCellPixels(cells).pixels)).toEqual([[0, 255], [255, 255]]); // prettier-ignore
});
