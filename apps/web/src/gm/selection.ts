import { distance, type Point } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import type { SceneToken } from "../map/map-model.ts";
import type { TokenMove } from "../rendering/map-view.ts";
import { snapToken } from "../rendering/squares.ts";

interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The rectangle between two opposite corners. */
export function rectBetween([ax, ay]: Point, [bx, by]: Point): Rect {
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    width: Math.abs(ax - bx),
    height: Math.abs(ay - by),
  };
}

export const isInside = ([x, y]: Point, rect: Rect): boolean =>
  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;

/** Those with their middle there. */
export const tokenIdsInside = (tokens: readonly SceneToken[], rect: Rect): string[] =>
  tokens.filter(({ position }) => isInside(position, rect)).map(({ id }) => id);

export const isOnToken = (point: Point, tokens: readonly SceneToken[], square: number): boolean =>
  tokens.some(({ position, size }) => distance(position, point) <= (size * square) / 2);

/**
 * Moves tokens by whole squares. Several of them keep their places among themselves, so they stop
 * all together when one meets the border. Empty if nothing moves.
 */
export function moveBySquares(
  tokens: readonly SceneToken[],
  [columns, rows]: Point,
  { image, grid }: Pick<Scene, "image" | "grid">,
): TokenMove[] {
  const [first] = tokens;
  if (!first) return [];
  const wanted: Point = [columns * grid.size, rows * grid.size];
  const goBy = ({ position: [x, y], size }: SceneToken, [dx, dy]: Point): Point =>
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
