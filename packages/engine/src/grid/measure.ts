import type { Point } from "../geometry.ts";

/**
 * How a diagonal step counts: `same` as any other, or `alternating`, where the first is worth one
 * square, the second two, and so on.
 */
export type DiagonalRule = "same" | "alternating";

/** In squares. Hides the rounding errors of positions in pixels. */
const TOLERANCE = 1e-6;

/** Half a square, from the middle of a token as wide as two, does not count: it is still on it. */
const wholeSquares = (pixels: number, size: number) =>
  Math.max(0, Math.ceil(Math.abs(pixels) / size - 0.5 - TOLERANCE));

/**
 * The squares of each leg of a path, whose points are in pixels. The alternation goes on from a leg to
 * the next, so a leg can be worth more than the same one alone.
 */
export function countLegs(points: readonly Point[], size: number, rule: DiagonalRule): number[] {
  let diagonals = 0;
  return points.slice(1).map(([x, y], index) => {
    const [fromX, fromY] = points[index] ?? [x, y];
    const columns = wholeSquares(x - fromX, size);
    const rows = wholeSquares(y - fromY, size);
    const before = Math.floor(diagonals / 2);
    diagonals += Math.min(columns, rows);
    const added = rule === "alternating" ? Math.floor(diagonals / 2) - before : 0;
    return Math.max(columns, rows) + added;
  });
}
