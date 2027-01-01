import type { Rect, Size } from "./camera.ts";

/** Every graphics card with WebGL 2 has textures of this size. */
export const TILE_SIDE = 2048;

/** Splits an image into parts that fit in a texture. */
export function splitIntoTiles({ width, height }: Size): Rect[] {
  const tiles: Rect[] = [];
  for (let y = 0; y < height; y += TILE_SIDE) {
    for (let x = 0; x < width; x += TILE_SIDE) {
      tiles.push({
        x,
        y,
        width: Math.min(TILE_SIDE, width - x),
        height: Math.min(TILE_SIDE, height - y),
      });
    }
  }
  return tiles;
}
