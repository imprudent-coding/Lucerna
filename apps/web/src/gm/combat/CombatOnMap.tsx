import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { MapShape } from "../../rendering/map-view.ts";
import { useGm } from "../gm-context.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { useShortcuts } from "../shortcuts.ts";
import { NEXT_KEY, PREVIOUS_KEY, useCombat } from "./combat-context.ts";
import { CombatNews, describeNews } from "./CombatNews.tsx";
import "./combat.css";
import { MarkTokens } from "./markers/MarkTokens.tsx";
import { StateOnMap } from "./markers/StateOnMap.tsx";
import { nameOf } from "./describe.ts";

const COLOR = "#ffc14d";
const INK = "#15120f";

/** A held key must not pass one turn after the other. */
const once = (run: () => void) => (event: KeyboardEvent) => {
  if (!event.repeat) run();
};

/** The part of the combat that does not need its panel: the turn on the map, the keys and the news. */
export function CombatOnMap() {
  const { t } = useTranslation();
  const { state, scene, tokens, isPlayPaused } = useGm();
  const { next, previous, undo, undoLabel, warning, news, hasPanel } = useCombat();
  const { turn } = state.session;
  const token = tokens.find(({ creature }) => creature.id === turn?.creatureId);
  const [x, y] = token?.position ?? [0, 0];
  const radius = token && scene ? (token.size * scene.grid.size) / 2 : 0;
  const shapes = useMemo((): MapShape[] => {
    if (radius === 0) return [];
    const center = [x, y] as const;
    const around = radius * 1.12;
    const side = Math.min(radius * 0.45, around);
    const tip = y - around;
    // The arrow tells it from a selected token, without the color.
    const arrow = [[x, tip], [x - side, tip - side * 1.3], [x + side, tip - side * 1.3]] as const; // prettier-ignore
    return [
      { id: "edge", kind: "circle", center, radius: around, stroke: { color: INK, width: 9 } },
      { id: "ring", kind: "circle", center, radius: around, stroke: { color: COLOR, width: 5 } },
      { id: "arrow", kind: "polygon", points: arrow, fill: { color: COLOR }, stroke: { color: INK, width: 2 } }, // prettier-ignore
    ];
  }, [x, y, radius]);

  useShortcuts(
    isPlayPaused
      ? []
      : [
          ...(turn
            ? [
                { keys: [NEXT_KEY], name: t("gm.combat.next"), run: once(next) },
                { keys: [PREVIOUS_KEY], name: t("gm.combat.previous"), run: once(previous) },
              ]
            : []),
          ...(undoLabel === null
            ? []
            : [{ keys: ["Ctrl+Z"], name: t("gm.combat.undoKey"), run: once(undo) }]),
        ],
  );

  return (
    <>
      <MarkTokens />
      {shapes.length > 0 && <MapOverlay shapes={shapes} layer="above" />}
      <div className="combat-on-map">
        {/* Always there, as screen readers only follow regions that they already know. */}
        <p className="visually-hidden" role="status">
          {[
            turn &&
              t("gm.combat.turnOf", { round: turn.round, name: nameOf(state, turn.creatureId) }),
            warning,
            ...news.map((item) => describeNews(t, item)),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
        {!hasPanel && !isPlayPaused && <CombatNews />}
        {!isPlayPaused && <StateOnMap />}
      </div>
    </>
  );
}
