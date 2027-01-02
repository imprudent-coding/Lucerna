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
  /** That of the selected token, or the one chosen in the panel. */
  readonly selectedId: string | null;
  /** Its token on the map is selected too. */
  readonly select: (creatureId: string | null) => void;
  readonly placing: Placing | null;
  /** Asks where to put them on the map. */
  readonly place: (creatureIds: readonly string[], options?: { isDragged?: boolean }) => void;
  readonly stopPlacing: () => void;
  readonly dialog: CreatureDialog | null;
  readonly openDialog: (dialog: CreatureDialog) => void;
  readonly closeDialog: () => void;
}

export function useCreatures({
  tokens,
  selectedTokenId,
  selectToken,
  focusMap,
}: {
  tokens: readonly SceneToken[];
  selectedTokenId: string | null;
  selectToken: (tokenId: string | null) => void;
  focusMap: () => void;
}) {
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [dialog, openDialog] = useState<CreatureDialog | null>(null);

  const select = useCallback(
    (creatureId: string | null) => {
      selectToken(tokens.find(({ creature }) => creature.id === creatureId)?.id ?? null);
      setChosenId(creatureId);
    },
    [tokens, selectToken],
  );
  const place = useCallback(
    (creatureIds: readonly string[], { isDragged = false } = {}) => {
      // So that the arrow keys move the view, to look for the place.
      selectToken(null);
      setPlacing({ creatureIds, isDragged });
    },
    [selectToken],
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

  const selectedId = tokens.find(({ id }) => id === selectedTokenId)?.creature.id ?? chosenId;
  const creatures = useMemo<Creatures>(
    () => ({ selectedId, select, placing, place, stopPlacing, dialog, openDialog, closeDialog }),
    [selectedId, select, placing, place, stopPlacing, dialog, closeDialog],
  );
  return { creatures, forget };
}
