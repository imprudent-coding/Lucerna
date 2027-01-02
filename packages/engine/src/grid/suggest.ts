import type { Grid, ImageSize } from "@lucerna/schema";
import type { FoundGrid } from "./find.ts";
import type { NamedGrid } from "./name.ts";

export interface SuggestedGrid {
  readonly grid: Grid;
  readonly source: "name" | "drawing";
}

/** Difference of size between two readings of the same grid. */
const SAME_SIZE = 0.03;

/** The tiles of a floor can look like a grid: as many of them in each square. */
const MAX_TILES = 4;

/**
 * What is drawn is more exact than the name, which can include a border or be about another unit. So
 * it corrects the name, except when the squares of a name such as `33x20` are divided in equal parts.
 * Pixels such as `200x200 pixel` can be of anything, and fit most images.
 */
export function suggestGrid(
  named: NamedGrid | null,
  found: FoundGrid | null,
): SuggestedGrid | null {
  if (!named) return found && { grid: found.grid, source: "drawing" };
  if (!found) return { grid: named.grid, source: "name" };
  const parts = named.grid.size / found.grid.size;
  const whole = Math.round(parts);
  if (whole < 1 || whole > MAX_TILES || Math.abs(parts / whole - 1) > SAME_SIZE) {
    return { grid: found.grid, source: "drawing" };
  }
  if (whole === 1) return { grid: found.grid, source: "name" };
  return named.kind === "pixels"
    ? { grid: found.grid, source: "drawing" }
    : { grid: named.grid, source: "name" };
}

/** The squares on each side of the image, with those cut by its border if half of them is there, and at least one. */
export function countSquares({ width, height }: ImageSize, { size }: Grid) {
  return {
    columns: Math.max(1, Math.round(width / size)),
    rows: Math.max(1, Math.round(height / size)),
  };
}
