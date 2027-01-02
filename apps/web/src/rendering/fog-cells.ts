import type { FogCells } from "./map-view.ts";

/** Nothing explored and nothing covered. */
const NO_CELLS: FogCells = { cellSize: 1, columns: 1, rows: 1, explored: new Uint8Array(1) };

export interface CellPixels {
  readonly cellSize: number;
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha of each cell: explored in red, not covered in green. */
  readonly pixels: Uint8Array;
}

const has = (mask: Uint8Array | undefined, cell: number) =>
  (((mask?.[cell >> 3] ?? 0) << (cell & 7)) & 0x80) !== 0;

/** A texture of the masks, with a pixel for each cell. */
export function toCellPixels(cells: FogCells | null): CellPixels {
  const { cellSize, columns, rows, explored, covered } = cells ?? NO_CELLS;
  const pixels = new Uint8Array(4 * columns * rows);
  for (let cell = 0; cell < columns * rows; cell++) {
    pixels[4 * cell] = has(explored, cell) ? 255 : 0;
    pixels[4 * cell + 1] = has(covered, cell) ? 0 : 255;
    pixels[4 * cell + 3] = 255;
  }
  return { cellSize, width: columns, height: rows, pixels };
}
