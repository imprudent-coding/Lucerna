import type { Exploration, Scene } from "@lucerna/schema";
import { useCallback, useMemo, useRef, useState } from "react";
import { useGm } from "../gm-context.ts";
import { DraftPreview, paint, type Draft, type PaintFog } from "./fog.ts";

interface Sent {
  readonly id: number;
  readonly command: PaintFog;
}

let lastId = 0;

/** Sends what the GM paints, one thing after the other, and shows it before the answer. */
export function useFogPainting(scene: Scene, draft: Draft | null) {
  const { state, getState, send } = useGm();
  const [sent, setSent] = useState<readonly Sent[]>([]);
  const [preview] = useState(() => new DraftPreview());
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  /** So that an undo takes back the stroke before it, and not the one before that. */
  const inTurn = useCallback(<Value>(work: () => Promise<Value>): Promise<Value> => {
    const result = queue.current.then(work);
    queue.current = result.catch(() => undefined);
    return result;
  }, []);

  const saved = state.explorations.find(({ sceneId }) => sceneId === scene.id);
  const expected = useMemo(
    () =>
      sent
        .filter(({ command }) => command.sceneId === scene.id)
        .reduce<Exploration | undefined>((fog, { command }) => paint(state, scene, fog, command), saved), // prettier-ignore
    [sent, saved, state, scene],
  );
  const exploration = useMemo(
    () => (draft ? preview.update(state, scene, expected, draft) : expected),
    [draft, preview, state, scene, expected],
  );

  const paintFog = useCallback(
    async (command: PaintFog) => {
      const id = ++lastId;
      setSent((all) => [...all, { id, command }]);
      const { ok } = await inTurn(() => send(command));
      // Done or refused, the state says it now.
      setSent((all) => all.filter((other) => other.id !== id));
      return ok;
    },
    [inTurn, send],
  );
  /** `isStep` is false if nothing changed that can be taken back. */
  const clear = useCallback(
    (type: "clear_fog" | "clear_exploration") =>
      inTurn(async () => {
        const before = getState().lastStep?.id;
        const { ok } = await send({ type, sceneId: scene.id });
        return { ok, isStep: getState().lastStep?.id !== before };
      }),
    [inTurn, send, getState, scene.id],
  );
  /** Returns the command that was taken back, with the scene if it was the fog of another one, or null. */
  const undo = useCallback(
    () =>
      inTurn(async () => {
        const before = getState();
        const last = before.lastStep;
        if (!last || !(await send({ type: "undo", stepId: last.id })).ok) return null;
        const { scenes, explorations } = getState();
        // What did not change is the same object as before.
        const fogOf = (list: readonly Exploration[], id: string) => list.find(({ sceneId }) => sceneId === id); // prettier-ignore
        const changed = scenes.filter(({ id }) => fogOf(before.explorations, id) !== fogOf(explorations, id)); // prettier-ignore
        const isHere = changed.length === 0 || changed.some(({ id }) => id === scene.id);
        return { command: last.command, elsewhere: isHere ? null : (changed[0]?.name ?? null) };
      }),
    [inTurn, send, getState, scene.id],
  );
  return { exploration, paintFog, clear, undo };
}
