import { useCallback, useEffect, useMemo, useState } from "react";
import type { SceneToken } from "../../map/map-model.ts";

/** Creatures that wait for a place on the map. */
export interface Placing {
  readonly creatureIds: readonly string[];
  /** The button of the pointer is down, and they go where it is released. */
  readonly isDragged: boolean;
}

export type NewKind = "character" | "monster" | "monster_template";

/** What is open about a creature or a template. */
export type CreatureDialog =
  | { readonly action: "create"; readonly kind: NewKind }
  | { readonly action: "edit" | "appearances" | "delete" | "addSeveral"; readonly id: string };

/** What the panel, the map and the menu of a token share about the creatures. */
export interface Creatures {
  /** Those of the selected tokens, or the one chosen in the panel. */
  readonly selectedIds: readonly string[];
  /** Its token on the map is selected too. `isAdded` keeps the others, or takes away this one. */
  readonly select: (creatureId: string | null, options?: { isAdded?: boolean }) => void;
  readonly placing: Placing | null;
  /** Asks where to put them on the map. */
  readonly place: (creatureIds: readonly string[], options?: { isDragged?: boolean }) => void;
  readonly stopPlacing: () => void;
  readonly dialog: CreatureDialog | null;
  readonly openDialog: (dialog: CreatureDialog) => void;
  readonly closeDialog: () => void;
}

export const toggle = (ids: readonly string[], id: string): string[] =>
  ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];

export function useCreatures({
  tokens,
  selected,
  selectTokens,
  canSelect,
  focusMap,
}: {
  tokens: readonly SceneToken[];
  selected: readonly SceneToken[];
  selectTokens: (tokenIds: readonly string[]) => void;
  canSelect: boolean;
  focusMap: () => void;
}) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [dialog, openDialog] = useState<CreatureDialog | null>(null);

  const select = useCallback(
    (creatureId: string | null, { isAdded = false } = {}) => {
      const token = tokens.find(({ creature }) => creature.id === creatureId);
      if (token && !canSelect) return;
      const others = selected.map(({ id }) => id);
      const isGroup = isAdded && token !== undefined;
      if (isGroup) selectTokens(toggle(others, token.id));
      else selectTokens(token ? [token.id] : []);
      setChosenId(isGroup ? null : creatureId);
    },
    [tokens, selected, selectTokens, canSelect],
  );
  const place = useCallback(
    (creatureIds: readonly string[], { isDragged = false } = {}) => {
      // So that the arrow keys move the view, to look for the place.
      selectTokens([]);
      setPlacing({ creatureIds, isDragged });
    },
    [selectTokens],
  );
  useEffect(() => {
    // On the button that was pressed, Enter would press it again. An effect, because a dialog that
    // closes gives the focus back to its button first.
    if (placing && !placing.isDragged) focusMap();
  }, [placing, focusMap]);
  const stopPlacing = useCallback(() => setPlacing(null), []);
  const closeDialog = useCallback(() => openDialog(null), []);
  /** The choice in the panel ends with another one on the map. */
  const forget = useCallback(() => setChosenId(null), []);

  const selectedIds = useMemo(
    () => (selected.length > 0 ? selected.map(({ creature }) => creature.id) : chosenId === null ? [] : [chosenId]), // prettier-ignore
    [selected, chosenId],
  );
  const creatures = useMemo<Creatures>(
    () => ({ selectedIds, select, placing, place, stopPlacing, dialog, openDialog, closeDialog }),
    [selectedIds, select, placing, place, stopPlacing, dialog, closeDialog],
  );
  return { creatures, forget };
}
