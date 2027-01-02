import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { Icon } from "../../../components/icons.tsx";
import type { MapShape } from "../../../rendering/map-view.ts";
import type { GmTool } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { useMapCursor, useMapEvents } from "../../map-events.ts";
import { MapOverlay } from "../../MapOverlay.tsx";
import { useFraming } from "../../players-screen/use-framing.ts";
import { rectBetween } from "../../selection.ts";
import { useShortcuts } from "../../shortcuts.ts";

/** A shorter side was only an uncertain click, in pixels of the page. */
const MIN_SIDE = 12;
const STROKE = { color: "#ffffff", width: 2.5 } as const;
const FILL = { color: "#9ccf8b", alpha: 0.2 } as const;

/** Sends a part of the map to the players' screen, then leaves the pointer as it was. */
function Framing() {
  const { t } = useTranslation();
  const { state, scene, view, setMode, showScene, focusMap } = useGm();
  const { area, isHere, frame, frameView, showWholeMap } = useFraming();
  const [drawn, setDrawn] = useState<ReturnType<typeof rectBetween> | null>(null);
  const leave = () => setMode("select");
  const then = (change: () => void) => () => {
    change();
    leave();
  };

  useEffect(focusMap, [focusMap]);
  useMapCursor(isHere ? "crosshair" : null);
  useMapEvents({
    onDrag: ({ phase, start, position }) => {
      if (!isHere || !scene) return false;
      const { width, height } = scene.image;
      const onMap = ([x, y]: typeof start) =>
        [Math.min(Math.max(x, 0), width), Math.min(Math.max(y, 0), height)] as const;
      const rect = rectBetween(onMap(start), onMap(position));
      setDrawn(phase === "move" ? rect : null);
      if (phase !== "end") return true;
      const side = Math.min(rect.width, rect.height);
      if (side * (view?.camera.scale ?? 1) >= MIN_SIDE && side >= 1) {
        frame(rect);
        leave();
      }
      return true;
    },
    // A click must not select a token under the area.
    onClick: () => isHere,
  });
  useShortcuts([
    ...(isHere ? [{ keys: ["Enter"], name: t("gm.players.frameView"), run: then(frameView) }] : []),
    { keys: ["Escape"], name: t("common.cancel"), run: leave },
  ]);

  const shapes = useMemo(
    (): MapShape[] =>
      drawn ? [{ id: "drawn", kind: "rect", rect: drawn, stroke: STROKE, fill: FILL }] : [],
    [drawn],
  );
  if (!scene) return null;
  return (
    <>
      <MapOverlay shapes={shapes} layer="above" />
      <div className="map-task">
        <p role="status">
          {isHere
            ? t("gm.players.frameHelp")
            : state.scene
              ? t("gm.players.frameElsewhere", { name: state.scene.name })
              : t("gm.players.frameNothing")}
        </p>
        {isHere ? (
          <>
            <Button onClick={then(frameView)}>{t("gm.players.frameView")}</Button>
            {area && <Button onClick={then(showWholeMap)}>{t("gm.players.showWholeMap")}</Button>}
          </>
        ) : (
          <Button kind="primary" onClick={() => showScene(scene.id)}>
            {t("gm.players.showThis")}
          </Button>
        )}
        <Button onClick={leave}>{t("common.cancel")}</Button>
      </div>
    </>
  );
}

export default {
  id: "framing",
  kind: "mode",
  order: 40,
  name: (t) => t("gm.players.framing"),
  keys: ["F"],
  icon: (
    <Icon>
      <path d="M3.5 5h17v11h-17zM9 20h6M12 16v4" />
      <path d="M7.5 12.5v-4h5" strokeDasharray="2 1.5" />
      <path d="M16.5 8.5v4h-5" strokeDasharray="2 1.5" />
    </Icon>
  ),
  Active: Framing,
} satisfies GmTool;
