import { expect, test } from "vitest";
import { splitIntoTiles } from "../src/rendering/tiles.ts";

test.each([
  [6600, 4000, 8],
  [16384, 16384, 64],
  [2048, 2049, 2],
  [1, 1, 1],
])("the tiles of %d × %d cover it once and fit in a texture", (width, height, count) => {
  const tiles = splitIntoTiles({ width, height });
  expect(tiles).toHaveLength(count);
  expect(tiles.reduce((sum, tile) => sum + tile.width * tile.height, 0)).toBe(width * height);
  const places = new Set(tiles.map(({ x, y }) => `${x},${y}`));
  expect(places.size).toBe(count);
  for (const tile of tiles) {
    expect([tile.x % 2048, tile.y % 2048]).toEqual([0, 0]);
    expect(tile.width).toBeLessThanOrEqual(2048);
    expect(tile.height).toBeLessThanOrEqual(2048);
    expect(tile.x + tile.width).toBeLessThanOrEqual(width);
    expect(tile.y + tile.height).toBeLessThanOrEqual(height);
  }
});
