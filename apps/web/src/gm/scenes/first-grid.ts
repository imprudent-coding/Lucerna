import type { NamedGrid } from "@lucerna/engine";
import type { Grid, ImageSize } from "@lucerna/schema";

/**
 * Squares on the longer side of a map of which nothing is known yet. A scene must have a grid: with a
 * number that no map has, this one is recognized after a reload too.
 */
const UNKNOWN_SQUARES = 30.7;
/** The server can round the size of a new image. */
const TOLERANCE = 0.001;

const unknownSize = ({ width, height }: ImageSize) =>
  Math.max(1, Math.max(width, height) / UNKNOWN_SQUARES);

/** That of the scale step is better, but it comes when the scene is already there. */
export const firstGrid = (named: NamedGrid | null, image: ImageSize): Grid =>
  named?.grid ?? { size: unknownSize(image), offsetX: 0, offsetY: 0 };

/** Nobody has given the scene its grid yet. */
export function hasUnknownGrid({ grid, image }: { grid: Grid; image: ImageSize }): boolean {
  return (
    grid.offsetX === 0 &&
    grid.offsetY === 0 &&
    Math.abs(grid.size / unknownSize(image) - 1) < TOLERANCE
  );
}
