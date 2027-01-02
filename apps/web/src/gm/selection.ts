import { distance, type Point } from "@lucerna/engine";
import type { SceneToken } from "../map/map-model.ts";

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
