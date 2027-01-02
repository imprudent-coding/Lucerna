import type { Point } from "../geometry.ts";

/**
 * How a diagonal step counts: `same` as any other, or `alternating`, where the first is worth one
 * square, the second two, and so on.
 */
export type DiagonalRule = "same" | "alternating";

/** In squares. Hides the rounding errors of positions in pixels. */
const TOLERANCE = 1e-6;

/** From the nearest squares of two places as wide as `widths` together. Half a square does not count. */
const squaresBetween = (pixels: number, size: number, widths: number) =>
  Math.max(0, Math.ceil(Math.abs(pixels) / size - widths / 2 + 0.5 - TOLERANCE));

/**
 * The squares of each leg of a path, whose points are in pixels. The alternation goes on from a leg to
 * the next, so a leg can be worth more than the same one alone. `widths` are the squares on a side of the
 * tokens in the middle of the first and of the last point, whose nearest square counts.
 */
export function countLegs(
  points: readonly Point[],
  size: number,
  rule: DiagonalRule,
  widths: { readonly first?: number; readonly last?: number } = {},
): number[] {
  const { first = 1, last = 1 } = widths;
  let diagonals = 0;
  return points.slice(1).map(([x, y], index) => {
    const [fromX, fromY] = points[index] ?? [x, y];
    const both = (index === 0 ? first : 1) + (index === points.length - 2 ? last : 1);
    const columns = squaresBetween(x - fromX, size, both);
    const rows = squaresBetween(y - fromY, size, both);
    const before = Math.floor(diagonals / 2);
    diagonals += Math.min(columns, rows);
    const added = rule === "alternating" ? Math.floor(diagonals / 2) - before : 0;
    return Math.max(columns, rows) + added;
  });
}
