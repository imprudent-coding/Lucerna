import { useCallback, useEffect, useState } from "react";
import type { Result } from "../backend/backend.ts";

/** The answer to a request, asked when the component appears. `load` must stay the same function. */
export function useLoaded<Value>(load: () => Promise<Result<Value>>): {
  /** Null while there is none. It stays during a new request. */
  result: Result<Value> | null;
  reload: () => void;
} {
  const [result, setResult] = useState<Result<Value> | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let isCurrent = true;
    void load().then((answer) => {
      if (isCurrent) setResult(answer);
    });
    return () => {
      isCurrent = false;
    };
  }, [load, attempt]);
  const reload = useCallback(() => setAttempt((current) => current + 1), []);
  return { result, reload };
}
