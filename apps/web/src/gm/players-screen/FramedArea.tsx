import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { MapShape } from "../../rendering/map-view.ts";
import { useGm } from "../gm-context.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { useShortcuts } from "../shortcuts.ts";
import { useFraming } from "./use-framing.ts";

const COLOR = "#9ccf8b";
/** Under the top side, in pixels of the page. */
const LABEL_OFFSET = [0, 14] as const;

/** Where the players are looking, on the map of the GM. */
export function FramedArea() {
  const { t } = useTranslation();
  const { isPlayPaused } = useGm();
  const { area, isHere, showWholeMap } = useFraming();
  const label = t("gm.players.framedArea");
  const shapes = useMemo((): MapShape[] => {
    if (!area || !isHere) return [];
    const { x, y, width } = area;
    return [
      {
        id: "border",
        kind: "rect",
        rect: area,
        stroke: { color: "#15120f", width: 6, alpha: 0.7 },
      },
      { id: "area", kind: "rect", rect: area, stroke: { color: COLOR, width: 3, dash: [14, 6] } },
      { id: "label", kind: "label", position: [x + width / 2, y], offset: LABEL_OFFSET, text: label, color: COLOR }, // prettier-ignore
    ];
  }, [area, isHere, label]);
  useShortcuts(
    isPlayPaused ? [] : [{ keys: ["W"], name: t("gm.players.showWholeMap"), run: showWholeMap }],
  );
  return shapes.length > 0 && <MapOverlay shapes={shapes} layer="above" />;
}
