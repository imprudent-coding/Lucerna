import type { Grid, ImageSize } from "@lucerna/schema";

/** What a file name says of the grid. */
export interface NamedGrid {
  readonly grid: Grid;
  /** `33x20`, or `70px`. */
  readonly kind: "squares" | "pixels";
  /** From the name for `squares`, otherwise counted. */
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

/** With the word after it, which can be its unit: also in `150x100_ft` and `150x100 (ft)`. */
const SIZE =
  /(?<!\d)(?<!\d[.,])(?<!\d\s*[x×])(\d{1,3})\s*(?:x|×|by)\s*(\d{1,3})(?!\d)(?![.,]\d)(?!\s*[x×]\s*\d)(?=[\s_.\-([]*(\p{L}+|['′])?)/giu;
const PIXELS =
  /(?<![\d.,])(?:(\d+)\s*(?:x|×|by)\s*)?(?<!\d)(\d{2,3})[\s_\-([]*(?:px|pix|pixels?|pps)(?!\p{L})/giu;
const HEXAGONS = /(?<!\p{L})(?:hex|hexes|hexagon\p{L}*|esagon\p{L}*)(?!\p{L})/iu;

/** How much of it a square is. */
const PER_SQUARE = new Map([
  ...["ft", "feet", "foot", "piedi", "piede", "'", "′"].map((unit) => [unit, 5] as const),
  ...["m", "mt", "metre", "metres", "meter", "meters", "metro", "metri"].map((unit) => [unit, 1.5] as const), // prettier-ignore
]);
/** Sizes of something else, such as a printed sheet or the image. */
// prettier-ignore
const OTHER_UNITS = new Set([
  "px", "pix", "pixel", "pixels", "pps", "ppi", "dpi", "mb", "k",
  "yd", "yds", "yard", "yards", "iarda", "iarde", "km", "cm", "mm",
  "centimetre", "centimetres", "centimeter", "centimeters", "centimetro", "centimetri",
  "millimetre", "millimetres", "millimeter", "millimeters", "millimetro", "millimetri",
]);

/**
 * Reads a size such as `33x20` from the name of an image, if it fits its proportions, or the pixels of
 * a square such as `70px`, if the image has a whole number of them. Feet and metres are converted, if
 * they make whole squares. Null if the name says nothing, two different things, or hexagons.
 */
export function gridFromName(name: string, image: ImageSize): NamedGrid | null {
  if (HEXAGONS.test(name)) return null;
  return only(readSquares(name, image)) ?? only(readPixels(name, image));
}

function readSquares(name: string, { width, height }: ImageSize): NamedGrid[] {
  return [...name.matchAll(SIZE)].flatMap((match): NamedGrid[] => {
    const unit = (match[3] ?? "").toLowerCase();
    if (OTHER_UNITS.has(unit)) return [];
    const perSquare = PER_SQUARE.get(unit) ?? 1;
    const columns = Number(match[1]) / perSquare;
    const rows = Number(match[2]) / perSquare;
    if (!Number.isInteger(columns) || !Number.isInteger(rows)) return [];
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
    const size = Number(match[2]);
    // Otherwise it is the size of the image.
    if (match[1] !== undefined && Number(match[1]) !== size) return [];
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
