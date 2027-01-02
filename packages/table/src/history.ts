import type { SceneEdit, Step } from "./edit-scene.ts";

/** Steps that a window can take back. */
export const MAX_STEPS = 200;

/**
 * What one window did on one scene, oldest first. It is not saved, and each step recognizes the elements
 * by their content, so it is still good after a lost connection.
 */
export interface History {
  readonly done: readonly Step[];
  /** The last one taken back is at the end. */
  readonly undone: readonly Step[];
}

export const EMPTY_HISTORY: History = { done: [], undone: [] };

/** To call when the edit is accepted. What was taken back before cannot be done again. */
export function record({ done }: History, step: Step): History {
  return { done: [...done, step].slice(-MAX_STEPS), undone: [] };
}

export interface Move {
  /** The command to send. */
  edit: SceneEdit;
  /** The history if it is accepted. */
  accepted: History;
  /** The history if it is refused: without this step, which would stop all the others. */
  refused: History;
}

export function undo({ done, undone }: History): Move | undefined {
  const step = done.at(-1);
  if (!step) return undefined;
  const rest = done.slice(0, -1);
  return {
    edit: step.undo,
    accepted: { done: rest, undone: [...undone, step] },
    refused: { done: rest, undone },
  };
}

export function redo({ done, undone }: History): Move | undefined {
  const step = undone.at(-1);
  if (!step) return undefined;
  const rest = undone.slice(0, -1);
  return {
    edit: step.edit,
    accepted: { done: [...done, step], undone: rest },
    refused: { done, undone: rest },
  };
}
