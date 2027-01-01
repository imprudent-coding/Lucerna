import { distance, type Point } from "@lucerna/engine";
import { clamp } from "./camera.ts";
import type { MapModel, MapToken, TokenMove } from "./map-view.ts";
import { clampToken, snapToken } from "./squares.ts";

/** How long a token takes to reach its new position, in milliseconds. */
export const GLIDE_MS = 200;

/** From 0 to 1, slowing down at the end. */
export function easeOut(elapsed: number, duration: number): number {
  return 1 - (1 - clamp(elapsed / duration, 0, 1)) ** 3;
}

/** Tokens dropped together, waiting for the model to have their new positions. */
export interface Drop {
  readonly moves: readonly TokenMove[];
  /** While the answer to this drop is awaited, updates about something else do not end the wait. */
  isAwaited: boolean;
}

interface Piece {
  token: MapToken;
  /** Where the token is, or is going to. */
  rest: Point;
  glide: { readonly from: Point; readonly start: number } | null;
  /** The moves that the model does not have yet, in order. The last one decided `rest`. */
  drops: Drop[];
}

interface Drag {
  readonly leadId: string;
  /** Where the pointer took the tokens, on the map. */
  readonly grab: Point;
  pointer: Point;
  readonly starts: Map<string, Point>;
}

const isSame = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];

/** Larger tokens first, so that they do not cover the smaller ones. */
export function inDrawingOrder(tokens: readonly MapToken[]): MapToken[] {
  return tokens.toSorted((a, b) => b.size - a.size);
}

/**
 * Where each token appears: in its place, on the way to it, or under the pointer. Times are in
 * milliseconds and come from the caller.
 */
export class TokenBoard {
  #model: MapModel;
  /** In drawing order. */
  #pieces = new Map<string, Piece>();
  #drag: Drag | null = null;
  readonly #hasMotion: () => boolean;

  constructor(model: MapModel, hasMotion: () => boolean) {
    this.#model = model;
    this.#hasMotion = hasMotion;
    this.update(model, 0);
  }

  update(model: MapModel, now: number): void {
    const isOtherMap = model.image.source !== this.#model.image.source;
    this.#model = model;
    const pieces = new Map<string, Piece>();
    for (const token of inDrawingOrder(model.tokens)) {
      const piece = this.#pieces.get(token.id);
      if (!piece || isOtherMap) {
        pieces.set(token.id, { token, rest: token.position, glide: null, drops: [] });
        continue;
      }
      pieces.set(token.id, piece);
      const isMoved = !isSame(token.position, piece.token.position);
      piece.token = token;
      // The position of an earlier move confirms it, and says nothing about the later ones.
      const confirmed = isMoved
        ? piece.drops.findIndex(({ moves }) =>
            moves.some(({ id, position }) => id === token.id && isSame(position, token.position)),
          )
        : -1;
      piece.drops.splice(0, confirmed + 1);
      const isWaiting = confirmed >= 0 || piece.drops.some(({ isAwaited }) => isAwaited);
      if (piece.drops.length === 0 || !isWaiting) {
        piece.drops = [];
        this.#sendTo(piece, token.position, now);
      }
    }
    this.#pieces = pieces;

    const drag = this.#drag;
    if (!drag) return;
    if (isOtherMap) drag.starts.clear();
    for (const id of drag.starts.keys()) {
      const piece = pieces.get(id);
      if (piece?.token.isDraggable) continue;
      if (piece) this.#leave(piece, this.#dragged(drag).get(id) ?? piece.rest, now);
      drag.starts.delete(id);
    }
    if (drag.starts.size === 0) this.#drag = null;
  }

  /** The token drawn on top at a point. */
  tokenAt(point: Point, now: number): MapToken | null {
    const positions = this.positions(now);
    for (const [id, { token }] of [...this.#pieces].reverse()) {
      const position = positions.get(id);
      const radius = (token.size * this.#model.grid.size) / 2;
      if (position && distance(position, point) <= radius) return token;
    }
    return null;
  }

  positions(now: number): Map<string, Point> {
    const positions = new Map<string, Point>();
    for (const [id, piece] of this.#pieces) positions.set(id, positionOf(piece, now));
    if (this.#drag)
      for (const [id, position] of this.#dragged(this.#drag)) positions.set(id, position);
    return positions;
  }

  isMoving(now: number): boolean {
    return [...this.#pieces.values()].some(({ glide }) => glide && now < glide.start + GLIDE_MS);
  }

  /** The dragged tokens, with the place that each one left. */
  get ghosts(): ReadonlyMap<string, Point> {
    const ids = [...(this.#drag?.starts.keys() ?? [])];
    return new Map(
      ids.flatMap((id) => {
        const piece = this.#pieces.get(id);
        return piece ? [[id, piece.rest] as const] : [];
      }),
    );
  }

  /** Takes a token, and with it the other selected ones if it is selected too. */
  startDrag(id: string, grab: Point, now: number): boolean {
    const lead = this.#pieces.get(id)?.token;
    if (this.#drag || !lead?.isDraggable) return false;
    const starts = new Map<string, Point>();
    for (const [other, piece] of this.#pieces) {
      const { isSelected, isDraggable } = piece.token;
      if (other === id || (lead.isSelected && isSelected && isDraggable)) {
        starts.set(other, positionOf(piece, now));
      }
    }
    this.#drag = { leadId: id, grab, pointer: grab, starts };
    return true;
  }

  dragTo(pointer: Point): void {
    if (this.#drag) this.#drag.pointer = pointer;
  }

  cancelDrag(now: number): boolean {
    const drag = this.#drag;
    if (!drag) return false;
    this.#drag = null;
    for (const [id, position] of this.#dragged(drag)) {
      const piece = this.#pieces.get(id);
      if (piece) this.#leave(piece, position, now);
    }
    return true;
  }

  /**
   * Puts the tokens down. Returns `null`, and they go back, if they are where they were, which for a
   * token that is waiting is the place of its last move.
   */
  drop(isFree: boolean, now: number): Drop | null {
    const drag = this.#drag;
    if (!drag) return null;
    const from = this.#dragged(drag);
    const targets = this.#targets(drag, from, isFree);
    this.cancelDrag(now);
    const moves = targets.filter(({ id, position }) => {
      const piece = this.#pieces.get(id);
      return piece && !isSame(position, piece.rest);
    });
    if (moves.length === 0) return null;
    const drop: Drop = { moves, isAwaited: false };
    for (const { id, position } of moves) {
      const piece = this.#pieces.get(id);
      if (!piece) continue;
      piece.rest = position;
      piece.drops.push(drop);
    }
    return drop;
  }

  /**
   * Ends the wait for a drop that the model still does not have. A token goes to its position in the
   * model, unless it was moved again in the meantime.
   */
  giveBack(drop: Drop, now: number): void {
    for (const piece of this.#pieces.values()) {
      const index = piece.drops.indexOf(drop);
      if (index < 0) continue;
      const isLast = index === piece.drops.length - 1;
      piece.drops.splice(index, 1);
      if (!isLast) continue;
      piece.drops = [];
      this.#sendTo(piece, piece.token.position, now);
    }
  }

  /** All the tokens move by the same amount, until one of them meets the border. */
  #dragged({ grab, pointer, starts }: Drag): Map<string, Point> {
    const { image, grid } = this.#model;
    const move: [number, number] = [pointer[0] - grab[0], pointer[1] - grab[1]];
    for (const axis of [0, 1] as const) {
      let least = -Infinity;
      let most = Infinity;
      for (const [id, start] of starts) {
        const size = this.#pieces.get(id)?.token.size ?? 1;
        const low = clampToken([-Infinity, -Infinity], size, image, grid)[axis];
        const high = clampToken([Infinity, Infinity], size, image, grid)[axis];
        least = Math.max(least, low - start[axis]);
        most = Math.min(most, high - start[axis]);
      }
      // A token that is already over the border does not hold the others.
      move[axis] = clamp(move[axis], Math.min(least, 0), Math.max(most, 0));
    }
    return new Map([...starts].map(([id, [x, y]]) => [id, [x + move[0], y + move[1]] as const]));
  }

  #targets(drag: Drag, from: ReadonlyMap<string, Point>, isFree: boolean): TokenMove[] {
    const { image, grid } = this.#model;
    const sizeOf = (id: string) => this.#pieces.get(id)?.token.size ?? 1;
    if (isFree) {
      return [...from].map(([id, position]) => ({
        id,
        position: clampToken(position, sizeOf(id), image, grid),
      }));
    }
    // The others move exactly as much as the token under the pointer, so that the group keeps its
    // shape: rounding each one alone could send two of them opposite ways.
    const [leadId = drag.leadId] = from.has(drag.leadId) ? [drag.leadId] : from.keys();
    const start = drag.starts.get(leadId);
    const end = from.get(leadId);
    if (!start || !end) return [];
    const [x, y] = snapToken(end, sizeOf(leadId), image, grid);
    return [...drag.starts].map(([id, other]) => ({
      id,
      position: snapToken(
        [other[0] + x - start[0], other[1] + y - start[1]],
        sizeOf(id),
        image,
        grid,
      ),
    }));
  }

  #sendTo(piece: Piece, position: Point, now: number): void {
    if (isSame(piece.rest, position)) return;
    const from = positionOf(piece, now);
    piece.rest = position;
    this.#leave(piece, from, now);
  }

  /** Goes from a position to the place of the token. */
  #leave(piece: Piece, from: Point, now: number): void {
    piece.glide = this.#hasMotion() ? { from, start: now } : null;
  }
}

function positionOf({ rest, glide }: Piece, now: number): Point {
  if (!glide) return rest;
  const progress = easeOut(now - glide.start, GLIDE_MS);
  if (progress === 1) return rest;
  const [x, y] = glide.from;
  return [x + (rest[0] - x) * progress, y + (rest[1] - y) * progress];
}
