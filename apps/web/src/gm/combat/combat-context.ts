import type { TableState } from "@lucerna/schema";
import { createContext, use } from "react";
import type { CommandInput } from "../../backend/backend.ts";
import type { Combatant } from "./model.ts";
import type { NewsItem } from "./news.ts";

export const NEXT_KEY = "N";
export const PREVIOUS_KEY = "B";

/** The fight, for the panel, the map and the menu of a token. */
export interface Combat {
  /** One of its actions waits for an answer. Others are ignored meanwhile. */
  readonly isBusy: boolean;
  readonly start: () => void;
  /** These two bring the map to the creature, if it is out of view in this window. */
  readonly next: () => void;
  readonly previous: () => void;
  readonly end: () => void;
  readonly undo: () => void;
  /** What `undo` takes back, or null if there is nothing. */
  readonly undoLabel: string | null;
  /** Waiting for a result. True if it was done. */
  readonly add: (creatureIds: readonly string[]) => Promise<boolean>;
  readonly remove: (creatureId: string) => Promise<boolean>;
  /** Typed or rolled. Like `reorder`, it says what the new order does to the round. */
  readonly setResults: (results: readonly Combatant[]) => Promise<boolean>;
  /** The whole new order. */
  readonly reorder: (creatureIds: readonly string[]) => Promise<boolean>;
  /**
   * Changes hit points or markers. Says what `describe` returns, with a button to take it back, or that nothing
   * has changed. True if the command was accepted.
   */
  readonly change: (
    command: CommandInput,
    describe?: (before: TableState, after: TableState) => string,
  ) => Promise<boolean>;
  /** Of `before` and `after`, for the order that the GM is choosing. Empty if nobody is concerned. */
  readonly describeEffects: (after: readonly string[]) => string;
  /** What the players do not know about the turn, or null. */
  readonly warning: string | null;
  /** The creatures that the players see in the order. */
  readonly knownIds: ReadonlySet<string>;
  readonly news: readonly NewsItem[];
  /** Without a key, all of them. */
  readonly dismiss: (key?: string) => void;
  /** The panel shows the news. Otherwise the map does. */
  readonly hasPanel: boolean;
  readonly setHasPanel: (hasPanel: boolean) => void;
  /** The monsters of the same template have the same die. */
  readonly isRollShared: boolean;
  readonly shareRolls: (isShared: boolean) => void;
}

export const CombatContext = createContext<Combat | null>(null);

export function useCombat(): Combat {
  const combat = use(CombatContext);
  if (!combat) throw new Error("This is not in the GM screen");
  return combat;
}
