import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"; // prettier-ignore
import { moveTo, placeAt, type Place } from "./model.ts";

/** From an edge of the list, in pixels: nearer, the list scrolls. */
const EDGE = 36;
const SCROLL_STEP = 8;

interface Moving extends Place {
  /** `sent` while the answer is awaited, so that the creature does not go back for a moment. */
  readonly by: "pointer" | "keys" | "sent";
}

/**
 * Moves a creature in the order, with the pointer or with the keys, and sends the order once at the end. What is
 * kept is the creature that comes after, so another window can change the order meanwhile.
 */
export function useReorder(
  ids: readonly string[],
  send: (ids: readonly string[]) => Promise<boolean>,
) {
  const [moving, setMoving] = useState<Moving | null>(null);
  const shown = moving ? moveTo(ids, moving) : ids;
  const list = useRef<HTMLOListElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const latest = useRef({ ids, moving });
  useEffect(() => {
    latest.current = { ids, moving };
  });
  /** In the ref too: more events can arrive before the next rendering. */
  const change = useCallback((next: Moving | null) => {
    latest.current = { ...latest.current, moving: next };
    setMoving(next);
  }, []);

  const drop = useCallback(() => {
    const { ids, moving } = latest.current;
    if (!moving || moving.by === "sent") return;
    const after = moveTo(ids, moving);
    if (after.every((id, index) => id === ids[index])) return change(null);
    change({ ...moving, by: "sent" });
    void send(after).then(() => change(null));
  }, [send, change]);
  const cancel = useCallback(() => {
    if (latest.current.moving?.by !== "sent") change(null);
  }, [change]);

  const grab = (event: PointerEvent, id: string) => {
    if (event.button !== 0 || latest.current.moving?.by === "sent") return;
    stop.current?.();
    const listeners = new AbortController();
    const { signal } = listeners;
    let y = event.clientY;
    let frame = 0;
    const start = ids.indexOf(id);
    change({ ...placeAt(ids, id, start), by: "pointer" });
    const follow = () => {
      const rows = [...(list.current?.children ?? [])];
      const others = rows.filter(
        (row) => row instanceof HTMLElement && row.dataset.creature !== id,
      );
      const index = others.filter((row) => {
        const { top, height } = row.getBoundingClientRect();
        return top + height / 2 < y;
      }).length;
      const { ids: now, moving } = latest.current;
      const place = placeAt(now, id, index);
      if (moving && place.before !== moving.before) change({ ...place, by: "pointer" });
    };
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      const space = list.current;
      if (!space) return;
      const { top, bottom } = space.getBoundingClientRect();
      const step = y < top + EDGE ? -SCROLL_STEP : y > bottom - EDGE ? SCROLL_STEP : 0;
      if (step === 0) return;
      const before = space.scrollTop;
      space.scrollTop += step;
      if (space.scrollTop !== before) follow();
    };
    const end = () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      stop.current = null;
    };
    stop.current = end;
    window.addEventListener(
      "pointermove",
      (move) => {
        // The list scrolls only once the pointer moves, not when a row near an edge is pressed.
        if (frame === 0) frame = requestAnimationFrame(scroll);
        y = move.clientY;
        follow();
      },
      { signal },
    );
    window.addEventListener("pointerup", () => (end(), drop()), { signal });
    window.addEventListener("pointercancel", () => (end(), cancel()), { signal });
    window.addEventListener("blur", () => (end(), cancel()), { signal });
    window.addEventListener(
      "keydown",
      (key) => {
        // No shortcut works while something is held, or it could pass the turn.
        key.preventDefault();
        key.stopPropagation();
        if (key.key !== "Escape") return;
        end();
        cancel();
      },
      { signal, capture: true },
    );
  };

  /** Space or Enter takes the creature and leaves it, the arrows move it, Escape puts it back. */
  const press = (event: KeyboardEvent, id: string) => {
    const { key } = event;
    const { ids, moving } = latest.current;
    const isTaken = moving?.id === id && moving.by === "keys";
    if (key === " " || key === "Enter") {
      event.preventDefault();
      if (event.repeat) return;
      if (isTaken) drop();
      else if (!moving) change({ ...placeAt(ids, id, ids.indexOf(id)), by: "keys" });
      return;
    }
    if (!isTaken) return;
    const index = moveTo(ids, moving).indexOf(id);
    const targets: Partial<Record<string, number>> = {
      ArrowUp: index - 1,
      ArrowDown: index + 1,
      Home: 0,
      End: ids.length,
    };
    const target = targets[key];
    if (target !== undefined) change({ ...placeAt(ids, id, target), by: "keys" });
    else if (key === "Escape") cancel();
    // The other keys are not for the shortcuts, or N would pass the turn.
    if (key !== "Tab") event.preventDefault();
  };
  const leave = () => {
    if (latest.current.moving?.by === "keys") cancel();
  };

  return { moving, shown, list, grab, press, leave };
}
