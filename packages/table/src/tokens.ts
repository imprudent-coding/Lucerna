import type { Changes, Point, TableState, Token } from "@lucerna/schema";
import { idMaker, type CommandContext } from "./context.ts";
import { findCreature } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import { findById } from "./refusal.ts";
import { findScene } from "./scenes.ts";

export function placeTokens(
  state: TableState,
  { sceneId, tokens }: CommandOf<"place_tokens">,
  context: CommandContext,
): Changes {
  findScene(state, sceneId);
  const newId = idMaker(state, context);
  return {
    tokens: tokens.map(({ creatureId, position, size, hidden }) => ({
      id: newId(),
      sceneId,
      creatureId: findCreature(state, creatureId).id,
      position,
      size,
      hidden,
      controlledBy: [],
    })),
  };
}

export function editToken(state: TableState, id: string, fields: Partial<Token>): Changes {
  return { tokens: [{ ...findById(state.tokens, "token", id), ...fields }] };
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
