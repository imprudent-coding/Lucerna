import type { Scene, TableState } from "@lucerna/schema";
import {
  applyCommand,
  EMPTY_HISTORY,
  isDone,
  makeStep,
  record,
  redo,
  undo,
  type History,
  type SceneEdit,
  type Step,
} from "@lucerna/table";
import type { BackendError, GmTable } from "../../backend/backend.ts";

/**
 * The server closes the connection for a message of more than 256 KiB. The rest is for what the
 * connection adds.
 */
export const MAX_EDIT_BYTES = 256 * 1024 - 1024;

type Direction = "do" | "undo" | "redo";
export type EditProblem = BackendError | "too_large";
export type CommitResult = "sent" | "unchanged" | "refused";

/** An edit that is on this screen, and still has no answer. */
interface Pending {
  readonly key: string;
  readonly sceneId: string;
  readonly direction: Direction;
  readonly step: Step;
  readonly edit: SceneEdit;
  /** The connection was lost before the answer: the next state tells if it was done. */
  isLost: boolean;
}

interface Snapshot {
  readonly pending: readonly Pending[];
  readonly histories: ReadonlyMap<string, History>;
}

/** With another size of the image, what was done before does not fit any more. */
const keyOf = ({ id, image }: Scene) => `${id} ${image.width} ${image.height}`;

/** Nothing that an edit uses. */
const NO_CONTEXT = {
  newId: () => {
    throw new Error("An edit of a scene makes no ids");
  },
  findImage: () => undefined,
};

function withEdit(state: TableState, scene: Scene, edit: SceneEdit): Scene {
  if (isDone(scene, edit)) return scene;
  const table = { ...state, scene, scenes: [scene] };
  const result = applyCommand(table, { ...edit, requestId: "preview" }, NO_CONTEXT);
  return (result.ok && result.state.scenes[0]) || scene;
}

/** A saved scene with the edits that have no answer yet. */
export const showEdits = (state: TableState, saved: Scene, pending: readonly Pending[]): Scene =>
  pending
    .filter(({ sceneId }) => sceneId === saved.id)
    .reduce((scene, { edit }) => withEdit(state, scene, edit), saved);

/**
 * What this window does on the scenes of a table. Each edit is on the screen at once, before its
 * answer, and can be taken back. See docs/decisions/0026.
 */
export class SceneEdits {
  readonly #table: Pick<GmTable, "getSnapshot" | "subscribe" | "send">;
  readonly #tell: (problem: EditProblem) => void;
  readonly #listeners = new Set<() => void>();
  #snapshot: Snapshot = { pending: [], histories: new Map() };
  #stopWaiting: (() => void) | null = null;

  constructor(
    table: Pick<GmTable, "getSnapshot" | "subscribe" | "send">,
    tell: (problem: EditProblem) => void,
  ) {
    this.#table = table;
    this.#tell = tell;
  }

  readonly getSnapshot = (): Snapshot => this.#snapshot;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  };

  historyOf(scene: Scene): History {
    return this.#snapshot.histories.get(keyOf(scene)) ?? EMPTY_HISTORY;
  }

  /** Makes of `before`, which was on the screen, the scene `after`. */
  commit(before: Scene, after: Scene): CommitResult {
    const step = makeStep(before, after);
    if (!step) return "unchanged";
    const history = record(this.historyOf(before), step);
    return this.#send(before, "do", step, step.edit, history) ? "sent" : "refused";
  }

  /** False if there is nothing to take back, or it cannot be sent. */
  undo(scene: Scene): boolean {
    const history = this.historyOf(scene);
    const step = history.done.at(-1);
    const move = undo(history);
    return step && move ? this.#send(scene, "undo", step, move.edit, move.accepted) : false;
  }

  redo(scene: Scene): boolean {
    const history = this.historyOf(scene);
    const step = history.undone.at(-1);
    const move = redo(history);
    return step && move ? this.#send(scene, "redo", step, move.edit, move.accepted) : false;
  }

  #send(
    scene: Scene,
    direction: Direction,
    step: Step,
    edit: SceneEdit,
    history: History,
  ): boolean {
    if (this.#table.getSnapshot().connection !== "connected") {
      this.#tell({ code: "connection_lost", params: {} });
      return false;
    }
    // Both ways, or what is done could not be taken back.
    if (direction === "do" && [step.edit, step.undo].some((way) => sizeOf(way) > MAX_EDIT_BYTES)) {
      this.#tell("too_large");
      return false;
    }
    // It was deleted in another window, which is already announced.
    if (!this.#hasScene(scene.id)) return false;
    const key = keyOf(scene);
    const entry: Pending = { key, sceneId: scene.id, direction, step, edit, isLost: false };
    const { pending, histories } = this.#snapshot;
    this.#publish([...pending, entry], new Map(histories).set(key, history));
    void this.#table.send(edit).then((result) => {
      if (result.ok) return this.#forget([entry]);
      if (result.error.code === "connection_lost") {
        entry.isLost = true;
        return this.#waitForState();
      }
      // It would stop all the steps before it.
      this.#forget([entry], ({ done, undone }) => ({
        done: done.filter((other) => other !== step),
        undone: undone.filter((other) => other !== step),
      }));
      if (!isMissing(result.error, scene.id)) this.#tell(result.error);
    });
    return true;
  }

  #hasScene(sceneId: string): boolean {
    const { content } = this.#table.getSnapshot();
    return !content || content.scenes.some(({ id }) => id === sceneId);
  }

  #waitForState(): void {
    if (this.#stopWaiting) return;
    const settle = () => {
      const { connection, content } = this.#table.getSnapshot();
      if (connection === "closed") return stop();
      if (connection !== "connected" || !content) return;
      stop();
      this.#settleLost(content);
    };
    const unsubscribe = this.#table.subscribe(settle);
    const stop = () => {
      unsubscribe();
      this.#stopWaiting = null;
    };
    this.#stopWaiting = stop;
    settle();
  }

  /** The server does the edits in order, so those before one that was done were done too. */
  #settleLost({ scenes }: TableState): void {
    const lost = this.#snapshot.pending.filter(({ isLost }) => isLost);
    let hasFailed = false;
    for (const sceneId of new Set(lost.map((entry) => entry.sceneId))) {
      const own = lost.filter((entry) => entry.sceneId === sceneId);
      const scene = scenes.find(({ id }) => id === sceneId);
      const last = scene ? own.findLastIndex(({ edit }) => isDone(scene, edit)) : -1;
      this.#forget(own.slice(0, last + 1));
      for (const entry of own.slice(last + 1).toReversed()) {
        hasFailed = true;
        this.#forget([entry], (history) => goBack(history, entry));
      }
    }
    if (hasFailed) this.#tell({ code: "connection_lost", params: {} });
  }

  #forget(entries: readonly Pending[], change?: (history: History) => History): void {
    const { pending, histories } = this.#snapshot;
    const next = new Map(histories);
    for (const { key } of change ? entries : []) {
      next.set(key, change?.(next.get(key) ?? EMPTY_HISTORY) ?? EMPTY_HISTORY);
    }
    this.#publish(
      pending.filter((entry) => !entries.includes(entry)),
      next,
    );
  }

  #publish(pending: readonly Pending[], histories: ReadonlyMap<string, History>): void {
    this.#snapshot = { pending, histories };
    for (const listener of [...this.#listeners]) listener();
  }
}

/** The scene was deleted meanwhile. */
const isMissing = ({ code, params }: BackendError, sceneId: string): boolean =>
  code === "not_found" && "of" in params && params.of === "scene" && params.id === sceneId;

/** The history without what was not done after all. */
function goBack({ done, undone }: History, { direction, step }: Pending): History {
  const without = (steps: readonly Step[]) => steps.filter((other) => other !== step);
  if (direction === "undo") return { done: [...done, step], undone: without(undone) };
  return { done: without(done), undone: direction === "redo" ? [...undone, step] : undone };
}

const sizeOf = (edit: SceneEdit) => new TextEncoder().encode(JSON.stringify(edit)).length;
