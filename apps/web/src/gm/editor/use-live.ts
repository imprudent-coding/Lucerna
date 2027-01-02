import { useCallback, useRef, useState } from "react";

/**
 * A state that the events can read as it is now: the first move of a drag, or a fast click, can come
 * before React has rendered what the event before it changed.
 */
export function useLive<Value>(initial: Value) {
  const [shown, setShown] = useState(initial);
  const now = useRef(initial);
  const read = useCallback(() => now.current, []);
  const write = useCallback((value: Value) => {
    now.current = value;
    setShown(value);
  }, []);
  return [shown, write, read] as const;
}
