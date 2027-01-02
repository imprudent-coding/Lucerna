import { useMemo, useState } from "react";
import type { MapShape } from "../rendering/map-view.ts";
import { useGm } from "./gm-context.ts";
import { useMapEvents } from "./map-events.ts";
import { MapOverlay } from "./MapOverlay.tsx";
import { isOnToken, rectBetween, tokenIdsInside } from "./selection.ts";

const STROKE = { color: "#ffffff", width: 2, dash: [6, 4] } as const;
const FILL = { color: "#ffffff", alpha: 0.12 } as const;

/** With Shift, a drag from an empty place adds the tokens in a rectangle to those selected. */
export function SelectionBox() {
  const { scene, tokens, selected, select } = useGm();
  const [rect, setRect] = useState<ReturnType<typeof rectBetween> | null>(null);
  useMapEvents({
    onDrag: ({ phase, start, position, shiftKey }) => {
      if (phase === "start") {
        return shiftKey && !isOnToken(start, tokens, scene?.grid.size ?? 0);
      }
      const drawn = rectBetween(start, position);
      setRect(phase === "move" ? drawn : null);
      if (phase !== "end") return;
      select([...new Set([...selected.map(({ id }) => id), ...tokenIdsInside(tokens, drawn)])]);
    },
  });
  const shapes = useMemo(
    (): MapShape[] =>
      rect ? [{ id: "selection", kind: "rect", rect, stroke: STROKE, fill: FILL }] : [],
    [rect],
  );
  return rect && <MapOverlay shapes={shapes} layer="above" />;
}
