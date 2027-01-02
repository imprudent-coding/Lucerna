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

/** The grid of a scene until someone gives it one. */
export const provisionalGrid = (image: ImageSize): Grid => ({
  size: unknownSize(image),
  offsetX: 0,
  offsetY: 0,
});

/** Nobody has given the scene its grid yet. This one is not to be drawn. */
export function hasProvisionalGrid({ grid, image }: { grid: Grid; image: ImageSize }): boolean {
  return (
    grid.offsetX === 0 &&
    grid.offsetY === 0 &&
    Math.abs(grid.size / unknownSize(image) - 1) < TOLERANCE
  );
}
