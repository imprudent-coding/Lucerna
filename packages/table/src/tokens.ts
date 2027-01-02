import { snapResized } from "@lucerna/engine";
import type { Changes, Creature, Point, Scene, TableState, Token } from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import { findCreature } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import { findById, Refusal } from "./refusal.ts";
import { findScene } from "./scenes.ts";

/** All of them or none. A creature is once on each scene. */
export function placeTokens(
  state: TableState,
  { sceneId, tokens }: CommandOf<"place_tokens">,
  context: CommandContext,
): Changes {
  findScene(state, sceneId);
  const newId = idMaker(state, context);
  const placed = new Set(
    state.tokens.filter((token) => token.sceneId === sceneId).map(({ creatureId }) => creatureId),
  );
  return {
    tokens: tokens.map(({ creatureId, position, size, hidden }) => {
      findCreature(state, creatureId);
      if (placed.has(creatureId)) {
        throw new Refusal({ code: "already_placed", params: { creatureId } });
      }
      placed.add(creatureId);
      return { id: newId(), sceneId, creatureId, position, size, hidden, controlledBy: [] };
    }),
  };
}

export function editToken(state: TableState, id: string, fields: Partial<Token>): Changes {
  return { tokens: [{ ...findById(state.tokens, "token", id), ...fields }] };
}

/** All of them or none, so that the players see one change. */
export function hideTokens(
  state: TableState,
  { tokenIds, hidden }: CommandOf<"set_tokens_hidden">,
): Changes {
  return { tokens: tokenIds.map((id) => ({ ...findById(state.tokens, "token", id), hidden })) };
}

/** With another size, and on the grid. If its appearance has a size, it looks the same and stays there. */
export function resizeToken(
  token: Token,
  size: number,
  { appearances, activeAppearanceId }: Creature,
  scene: Scene | undefined,
): Token {
  const shown = appearances.find(({ id }) => id === activeAppearanceId)?.size;
  if (size === token.size || shown !== undefined || !scene) return { ...token, size };
  const { image, grid } = scene;
  const [x, y] = snapResized(token.position, token.size, size, image, grid);
  return { ...token, size, position: [x, y] };
}

export function moveTokens(
  state: TableState,
  moves: readonly { tokenId: string; position: Point }[],
): Changes {
  const tokens = moves.map(({ tokenId, position }) => ({
    ...findById(state.tokens, "token", tokenId),
    position,
  }));
  return { tokens };
}

export function removeToken(state: TableState, id: string): Changes {
  findById(state.tokens, "token", id);
  return { deleted: { tokens: [id] } };
}
