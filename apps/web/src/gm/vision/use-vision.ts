import type { PlayersView, Scene, TableState, VisionMode } from "@lucerna/schema";
import { playersView, Sight } from "@lucerna/table";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { GmTable } from "../../backend/backend.ts";
import type { SceneToken } from "../../map/map-model.ts";
import { findNote, type Note } from "./notes.ts";
import { isFrozen, PlayersState } from "./players-state.ts";

const DEFAULT_MODE = "active_highlighted";
const NO_TOKENS: ReadonlySet<string> = new Set();

/** What the players see, for the GM. */
export interface Vision {
  /**
   * What the players' screen shows now. Null if this window cannot know it, or while the map is being edited and
   * nobody looks at it.
   */
  readonly view: PlayersView | null;
  readonly isFrozen: boolean;
  /** The mode to go back to from a frozen screen. */
  readonly lastMode: VisionMode;
  readonly note: Note | null;
  /** Of the scene on the map, if it is that of the players. */
  readonly unseenIds: ReadonlySet<string>;
  /** The players' screen takes the place of the map of the GM. */
  readonly isWatching: boolean;
  readonly watch: (isWatching: boolean) => void;
}

/**
 * The view comes from the function that the server uses, on the same state, and is never computed in another way.
 */
export function useVision({
  table,
  state,
  scene,
  tokens,
  isMapFree,
  isPlayPaused,
}: {
  table: GmTable;
  state: TableState;
  scene: Scene | undefined;
  tokens: readonly SceneToken[];
  /** No tool needs the map to be seen. */
  isMapFree: boolean;
  isPlayPaused: boolean;
}): Vision {
  const [players] = useState(() => new PlayersState(table));
  const { state: shown, mode: lastMode } = useSyncExternalStore(table.subscribe, players.read);
  const [sight] = useState(() => new Sight());
  const [isAsked, watch] = useState(false);
  if (isAsked && !isMapFree) watch(false);
  const isWatching = isAsked && isMapFree;

  const isNeeded = isWatching || !isPlayPaused;
  const view = useMemo(() => {
    if (!isNeeded || !shown) return null;
    const before = playersView(shown, sight);
    // Without a map to keep, that screen says that the game is paused.
    const hasMap = before.stage === "table" && before.scene !== undefined;
    return isFrozen(state) && !hasMap ? playersView(state, sight) : before;
  }, [isNeeded, shown, sight, state]);
  const sceneId = scene?.id;
  const unseenIds = useMemo(() => {
    if (!view || sceneId === undefined || shown?.session.sceneId !== sceneId) return NO_TOKENS;
    const seen = new Set(
      view.stage === "table" ? view.scene?.tokens.map(({ id }) => id) : undefined,
    );
    return new Set(tokens.map(({ id }) => id).filter((id) => !seen.has(id)));
  }, [view, shown, sceneId, tokens]);
  const note = useMemo(
    () => (view && !isFrozen(state) ? findNote(view, state) : null),
    [view, state],
  );
  return useMemo(
    () => ({
      view,
      isFrozen: state.session.visionMode === "frozen",
      lastMode: lastMode ?? DEFAULT_MODE,
      note,
      unseenIds,
      isWatching,
      watch,
    }),
    [view, state.session.visionMode, lastMode, note, unseenIds, isWatching],
  );
}
