import { snapResized } from "@lucerna/engine";
import type { Changes, Creature, Point, Scene, TableState, Token } from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import { findCreature } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import { moveBySquares } from "./move-by-squares.ts";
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

/** In squares, as it is on the map. */
export const shownSize = (token: Token, { appearances, activeAppearanceId }: Creature): number =>
  appearances.find(({ id }) => id === activeAppearanceId)?.size ?? token.size;

/** `after` in the place of `before`. If it looks larger or smaller, it goes on the grid and inside the map. */
function resettle(
  [before, oldCreature]: [Token, Creature],
  [after, creature]: [Token, Creature],
  scene: Scene | undefined,
): Token {
  const [from, to] = [shownSize(before, oldCreature), shownSize(after, creature)];
  if (from === to || !scene) return after;
  const [x, y] = snapResized(before.position, from, to, scene.image, scene.grid);
  return { ...after, position: [x, y] };
}

/** With another size. */
export const resizeToken = (
  token: Token,
  size: number,
  creature: Creature,
  scene: Scene | undefined,
): Token => resettle([token, creature], [{ ...token, size }, creature], scene);

const sceneOf = ({ scenes }: TableState, { sceneId }: Token) =>
  scenes.find(({ id }) => id === sceneId);

export function setTokenSize(
  state: TableState,
  { tokenId, size }: CommandOf<"set_token_size">,
): Changes {
  const token = findById(state.tokens, "token", tokenId);
  const creature = findCreature(state, token.creatureId);
  return { tokens: [resizeToken(token, size, creature, sceneOf(state, token))] };
}

/** The creature with other appearances, and its tokens on every scene. */
export function withAppearances(state: TableState, before: Creature, after: Creature): Changes {
  return {
    creatures: [after],
    tokens: state.tokens
      .filter(({ creatureId }) => creatureId === after.id)
      .map((token) => resettle([token, before], [token, after], sceneOf(state, token))),
  };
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

export function stepTokens(
  state: TableState,
  { sceneId, tokenIds, columns, rows }: CommandOf<"step_tokens">,
): Changes {
  const scene = findScene(state, sceneId);
  const here = state.tokens.filter((token) => token.sceneId === sceneId);
  const tokens = tokenIds.map((id) => {
    const token = findById(here, "token", id);
    const { position } = token;
    return { id, position, size: shownSize(token, findCreature(state, token.creatureId)) };
  });
  const moves = moveBySquares(tokens, [columns, rows], scene);
  return moveTokens(
    state,
    moves.map(({ id, position: [x, y] }) => ({ tokenId: id, position: [x, y] })),
  );
}

export function removeToken(state: TableState, id: string): Changes {
  findById(state.tokens, "token", id);
  return { deleted: { tokens: [id] } };
}
