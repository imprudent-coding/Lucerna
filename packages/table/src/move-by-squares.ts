import { snapToken, type Point } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";

interface TokenOnMap {
  readonly id: string;
  readonly position: Point;
  /** In squares, as it is on the map. */
  readonly size: number;
}

/**
 * Moves tokens by whole squares. Several of them keep their places among themselves, so they stop
 * all together when one meets the border. Empty if nothing moves.
 */
export function moveBySquares(
  tokens: readonly TokenOnMap[],
  [columns, rows]: Point,
  { image, grid }: Pick<Scene, "image" | "grid">,
): { id: string; position: Point }[] {
  const [first] = tokens;
  if (!first) return [];
  const wanted: Point = [columns * grid.size, rows * grid.size];
  const goBy = ({ position: [x, y], size }: TokenOnMap, [dx, dy]: Point): Point =>
    snapToken([x + dx, y + dy], size, image, grid);
  const target = goBy(first, wanted);
  const step: Point = [target[0] - first.position[0], target[1] - first.position[1]];
  const moves = tokens.map((token) => ({ id: token.id, position: goBy(token, step) }));
  const isStopped = moves.some(({ position }, index) => {
    const [x, y] = tokens[index]?.position ?? position;
    // A token that was not on the grid goes on it, by up to half a square.
    const limit = grid.size * 0.51;
    return (
      Math.abs(position[0] - x - wanted[0]) > limit || Math.abs(position[1] - y - wanted[1]) > limit
    );
  });
  if (tokens.length > 1 && isStopped) return [];
  return moves.filter(({ position }, index) => {
    const before = tokens[index]?.position;
    return position[0] !== before?.[0] || position[1] !== before[1];
  });
}
