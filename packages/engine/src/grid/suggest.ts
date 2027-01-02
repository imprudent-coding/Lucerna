import type { Grid, ImageSize } from "@lucerna/schema";
import type { FoundGrid } from "./find.ts";
import type { NamedGrid } from "./name.ts";

export interface SuggestedGrid {
  readonly grid: Grid;
  readonly source: "name" | "drawing";
}

/** Difference of size between two readings of the same grid. */
const SAME_SIZE = 0.03;

/**
 * The name of the file comes first. The drawing is more exact, so it corrects the name when they are
 * about the same squares.
 */
export function suggestGrid(
  named: NamedGrid | null,
  found: FoundGrid | null,
): SuggestedGrid | null {
  if (!named) return found && { grid: found.grid, source: "drawing" };
  const { size } = named.grid;
  const isSame = found !== null && Math.abs(found.grid.size - size) <= size * SAME_SIZE;
  return { grid: isSame ? found.grid : named.grid, source: "name" };
}

/** The squares on each side of the image, with those cut by its border if half of them is there. */
export function countSquares({ width, height }: ImageSize, { size }: Grid) {
  return { columns: Math.round(width / size), rows: Math.round(height / size) };
}
