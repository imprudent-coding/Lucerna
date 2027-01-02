import type { Scene, TableState } from "@lucerna/schema";
import { removedOpenings, type SceneEdit } from "@lucerna/table";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import type { GmTable } from "../../backend/backend.ts";
import { useNotify } from "../../components/notifications.tsx";
import type { Corner } from "./use-outline.ts";
import { SceneEdits, showEdits, type CommitResult } from "./scene-edits.ts";

/** The topic of the notification. */
const REMOVED = "removed-openings";

/** What the editor does with the scene on the map. */
export interface Editing {
  /**
   * Saves the scene as `after`, as one step. `before` is how it was on the screen. The GM is told of the
   * openings that go away, without those in `removed`, which are deleted on purpose.
   */
  readonly commit: (before: Scene, after: Scene, removed?: ReadonlySet<string>) => CommitResult;
  /** What was sent, or null. */
  readonly undo: () => SceneEdit | null;
  readonly redo: () => SceneEdit | null;
  /** How many edits were refused, now or after their answer: what was said before is not true any more. */
  readonly problems: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  /** Draws another scene in place of the one that is saved, as during a drag. Null for the saved one. */
  readonly preview: (scene: Scene | null) => void;
  /** Zones that could not be finished when their tool was left, by scene. */
  readonly unfinished: Map<string, readonly Corner[]>;
}

/** The scene with the last edits, also before their answer, and what to draw in its place. */
export function useSceneEdits(table: GmTable, state: TableState, saved: Scene | undefined) {
  const { i18n } = useTranslation();
  const notify = useNotify();
  const [problems, setProblems] = useState(0);
  const [edits] = useState(
    () =>
      new SceneEdits(table, (problem) => {
        setProblems((count) => count + 1);
        notify.withdraw(REMOVED);
        notify.error(problem === "too_large" ? i18n.t("gm.editor.tooLarge") : problem);
      }),
  );
  const { pending } = useSyncExternalStore(edits.subscribe, edits.getSnapshot);
  const scene = useMemo(() => saved && showEdits(state, saved, pending), [state, saved, pending]);
  const [unfinished] = useState(() => new Map<string, readonly Corner[]>());
  const [drawn, setDrawn] = useState<Scene | null>(null);
  const preview = useCallback((next: Scene | null) => setDrawn(next), []);
  const history = scene && edits.historyOf(scene);
  const canUndo = history !== undefined && history.done.length > 0;
  const canRedo = history !== undefined && history.undone.length > 0;
  const editing = useMemo<Editing>(
    () => ({
      commit: (before, after, removed) => {
        const result = edits.commit(before, after);
        const lost = removedOpenings(before, after).filter(({ id }) => !removed?.has(id));
        const count = result === "sent" ? lost.length : 0;
        if (count > 0) notify.info(i18n.t("gm.editor.removedOpenings", { count }), REMOVED);
        return result;
      },
      problems,
      undo: () => {
        const edit = history?.done.at(-1)?.undo;
        if (!scene || !edit || !edits.undo(scene)) return null;
        // It says that undo puts them back.
        notify.withdraw(REMOVED);
        return edit;
      },
      redo: () => {
        const edit = history?.undone.at(-1)?.edit;
        return scene && edit && edits.redo(scene) ? edit : null;
      },
      canUndo,
      canRedo,
      preview,
      unfinished,
    }),
    [edits, scene, history, problems, canUndo, canRedo, preview, unfinished, notify, i18n],
  );
  return { scene, drawnScene: drawn?.id === scene?.id ? (drawn ?? scene) : scene, editing };
}
