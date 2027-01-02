import { MAX_COMBATANTS } from "@lucerna/schema";
import type { SceneToken } from "../map/map-model.ts";
import type { Gm } from "./gm-context.ts";

/** One command, up to its limit, so the players see all of them change together. */
export function setHidden({ send }: Gm, tokens: readonly SceneToken[], hidden: boolean): void {
  const tokenIds = tokens.filter(({ isHidden }) => isHidden !== hidden).map(({ id }) => id);
  for (let first = 0; first < tokenIds.length; first += MAX_COMBATANTS) {
    const part = tokenIds.slice(first, first + MAX_COMBATANTS);
    void send({ type: "set_tokens_hidden", tokenIds: part, hidden });
  }
}
