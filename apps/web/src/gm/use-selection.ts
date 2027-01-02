import { useCallback, useReducer } from "react";

interface Selection {
  readonly canSelect: boolean;
  readonly chosenIds: readonly string[];
}

type Change = { readonly select: readonly string[] } | { readonly allow: boolean };

function reduce(current: Selection, change: Change): Selection {
  if ("select" in change) {
    return current.canSelect ? { ...current, chosenIds: change.select } : current;
  }
  // What was selected before does not come back when it is allowed again.
  return { canSelect: change.allow, chosenIds: change.allow ? current.chosenIds : [] };
}

/**
 * The selected tokens. While a tool has the arrow keys nothing can be selected, whatever asks it, or
 * the arrows would move tokens too. The rule is in the state, so it also holds for an old `selectTokens`.
 */
export function useSelection() {
  const [selection, change] = useReducer(reduce, { canSelect: true, chosenIds: [] });
  return {
    ...selection,
    selectTokens: useCallback((select: readonly string[]) => change({ select }), []),
    allowSelection: useCallback((allow: boolean) => change({ allow }), []),
  };
}
