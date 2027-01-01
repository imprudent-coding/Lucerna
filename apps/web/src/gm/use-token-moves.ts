import type { Point } from "@lucerna/engine";
import { useCallback, useState } from "react";
import type { TokenMove } from "../rendering/map-view.ts";
import type { Gm } from "./gm-context.ts";

/**
 * Moves the tokens on this screen at once, and takes them back if the move is refused. A new move
 * starts from the last one, even if its answer has not arrived yet.
 */
export function useTokenMoves(send: Gm["send"]) {
  const [pending, setPending] = useState<ReadonlyMap<string, TokenMove>>(new Map());

  const moveTokens = useCallback(
    async (moves: readonly TokenMove[]) => {
      setPending((current) => new Map([...current, ...moves.map((move) => [move.id, move] as const)])); // prettier-ignore
      const result = await send({
        type: "move_tokens",
        moves: moves.map(({ id, position }) => ({ tokenId: id, position: [...position] })),
      });
      // A later move of the same token has taken the place of this one.
      setPending((current) => new Map([...current].filter(([, move]) => !moves.includes(move))));
      if (!result.ok) throw new Error(result.error.code);
    },
    [send],
  );

  return { pending, moveTokens };
}

export function positionsOf(pending: ReadonlyMap<string, TokenMove>): Map<string, Point> {
  return new Map([...pending].map(([id, { position }]) => [id, position]));
}
