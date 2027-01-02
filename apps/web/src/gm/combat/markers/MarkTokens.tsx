import { useEffect, useMemo } from "react";
import { tokenMarksOf } from "../../../markers/seriousness.ts";
import { useGm } from "../../gm-context.ts";

/** The state of each creature on its token, with what only the GM sees. */
export function MarkTokens() {
  const { tokens, view } = useGm();
  const marks = useMemo(
    () =>
      new Map(
        tokens.flatMap(({ id, creature }) => {
          const marks = tokenMarksOf(creature.markers);
          return marks ? [[id, marks] as const] : [];
        }),
      ),
    [tokens],
  );
  useEffect(() => view?.markTokens(marks), [view, marks]);
  return null;
}
