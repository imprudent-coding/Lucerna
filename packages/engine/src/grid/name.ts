import type { Grid, ImageSize } from "@lucerna/schema";

/** What a file name says of the grid. */
export interface NamedGrid {
  readonly grid: Grid;
  /** `33x20`, or `70px`. */
  readonly kind: "squares" | "pixels";
  /** As written for `squares`, otherwise counted. */
  readonly columns: number;
  readonly rows: number;
}

/** Squares on a side. Fewer are more often something else, such as the proportions 4x3. */
const MIN_SQUARES = 5;
/** Pixels on the side of a square. */
const MIN_SIZE = 16;
const MAX_SIZE = 400;
/** Largest difference between the two sides of a square. */
const MAX_STRETCH = 0.015;
/** How far from a whole number of squares a map can be, when only their size is known. */
const MAX_REMAINDER = 0.03;
/** These are the names of the proportions of a screen. */
const SCREENS = new Set(["16x9", "9x16", "16x10", "10x16"]);

const SQUARES =
  /(?<!\d)(?<!\d[.,])(?<!\d\s*[x×])(\d{1,3})\s*(?:x|×|by)\s*(\d{1,3})(?!\d)(?![.,]\d)(?!\s*[x×]\s*\d)(?!\s*(?:px|pix|pps|ppi|dpi|ft|feet|foot|m|mt|metres|meters|metri|cm|mm|km|mb|k)(?![\p{L}]))(?!\s*['′])/giu;
const PIXELS = /(?<![\d.,])(\d{2,3})\s*(?:px|pixels?|pps)(?!\p{L})/giu;

/**
 * Reads a size such as `33x20` from the name of an image, if it fits its proportions, or the pixels of
 * a square such as `70px`, if the image has a whole number of them. Null if the name says nothing, or
 * two different things.
 */
export function gridFromName(name: string, image: ImageSize): NamedGrid | null {
  return only(readSquares(name, image)) ?? only(readPixels(name, image));
}

function readSquares(name: string, { width, height }: ImageSize): NamedGrid[] {
  return [...name.matchAll(SQUARES)].flatMap((match): NamedGrid[] => {
    const columns = Number(match[1]);
    const rows = Number(match[2]);
    if (Math.min(columns, rows) < MIN_SQUARES || SCREENS.has(`${columns}x${rows}`)) return [];
    const [across, down] = [width / columns, height / rows];
    const size = (across + down) / 2;
    if (size < MIN_SIZE || size > MAX_SIZE || Math.abs(across - down) > size * MAX_STRETCH)
      return [];
    return [{ grid: { size, offsetX: 0, offsetY: 0 }, kind: "squares", columns, rows }];
  });
}

function readPixels(name: string, { width, height }: ImageSize): NamedGrid[] {
  return [...name.matchAll(PIXELS)].flatMap((match): NamedGrid[] => {
    const size = Number(match[1]);
    const [columns, rows] = [Math.round(width / size), Math.round(height / size)];
    const isWhole = (length: number, count: number) =>
      Math.abs(length / size - count) <= MAX_REMAINDER;
    if (size < MIN_SIZE || size > MAX_SIZE || Math.min(columns, rows) < MIN_SQUARES) return [];
    if (!isWhole(width, columns) || !isWhole(height, rows)) return [];
    return [{ grid: { size, offsetX: 0, offsetY: 0 }, kind: "pixels", columns, rows }];
  });
}

/** Nothing if they disagree. */
function only(found: readonly NamedGrid[]): NamedGrid | null {
  const [first] = found;
  return first && found.every(({ grid }) => grid.size === first.grid.size) ? first : null;
}
