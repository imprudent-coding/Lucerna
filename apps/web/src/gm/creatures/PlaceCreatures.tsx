import type { Point } from "@lucerna/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import type { MapShape } from "../../rendering/map-view.ts";
import { useGm } from "../gm-context.ts";
import { useMapCursor, useMapEvents } from "../map-events.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { useShortcuts } from "../shortcuts.ts";
import { shownSizeOf } from "./model.ts";
import { findPlaces } from "./places.ts";
import type { Placing } from "./use-creatures.ts";

const STROKE = { color: "#ffffff", width: 2, dash: [8, 4] } as const;
const FILL = { color: "#e9b45c", alpha: 0.45 } as const;

/** Shows where the creatures go, and puts them there with a click, Enter or the end of a drag. */
export function PlaceCreatures({ placing: { creatureIds, isDragged } }: { placing: Placing }) {
  const { t } = useTranslation();
  const { state, scene, tokens, view, send, select, creatures: shared } = useGm();
  const { stopPlacing } = shared;
  /** Null when the pointer is elsewhere: then the middle of the view counts. */
  const [pointer, setPointer] = useState<Point | null>(null);
  const [, setCameraChanges] = useState(0);
  const isSent = useRef(false);

  const creatures = useMemo(() => {
    const here = new Set(tokens.map(({ creature }) => creature.id));
    const byId = new Map(state.creatures.map((creature) => [creature.id, creature]));
    // Another window can have placed or deleted one.
    return creatureIds.flatMap((id) => (here.has(id) ? [] : (byId.get(id) ?? [])));
  }, [creatureIds, state.creatures, tokens]);
  useEffect(() => {
    if (creatures.length === 0) stopPlacing();
  }, [creatures, stopPlacing]);

  const placesAt = (point: Point | null) =>
    scene && point
      ? findPlaces(creatures.map(shownSizeOf), point, tokens, scene.image, scene.grid)
      : [];
  const middle = () => {
    if (!view) return null;
    const { x, y, width, height } = view.visibleRect;
    return [x + width / 2, y + height / 2] as const;
  };
  const target = pointer ?? (isDragged ? null : middle());
  const places = placesAt(target);

  const placeAt = async (point: Point | null) => {
    // A second click can come before the first has its answer.
    if (!scene || !point || isSent.current) return;
    isSent.current = true;
    const positions = placesAt(point);
    stopPlacing();
    const answer = await send({
      type: "place_tokens",
      sceneId: scene.id,
      tokens: creatures.map((creature, index) => ({
        creatureId: creature.id,
        position: [...(positions[index] ?? point)],
        size: creature.size,
        // The specification does not say it. An enemy shown too early cannot be taken back.
        hidden: creature.kind === "monster",
      })),
    });
    const [first] = answer.ok ? answer.value.createdIds : [];
    if (first !== undefined) select([first]);
  };

  useMapCursor("copy");
  useMapEvents({
    onClick: ({ position }) => {
      if (position) void placeAt(position);
    },
    onPointerMove: (moved) => setPointer(moved?.position ?? null),
    onCameraChange: () => setCameraChanges((count) => count + 1),
  });
  useShortcuts([
    { keys: ["Enter"], name: t("gm.creatures.placeHere"), run: () => void placeAt(target) },
    { keys: ["Escape"], name: t("common.cancel"), run: stopPlacing },
  ]);

  const drop = useRef(placeAt);
  useEffect(() => {
    drop.current = placeAt;
  });
  useEffect(() => {
    if (!isDragged || !view) return;
    const pointOf = ({ target: over, clientX, clientY }: PointerEvent) =>
      over === view.canvas ? view.fromClient([clientX, clientY]) : null;
    const move = (event: PointerEvent) => setPointer(pointOf(event));
    const end = (event: PointerEvent) => {
      const point = pointOf(event);
      if (point) void drop.current(point);
      else stopPlacing();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", stopPlacing);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", stopPlacing);
    };
  }, [isDragged, view, stopPlacing]);

  const [first] = creatures;
  if (!scene || !first) return null;
  const { size: square } = scene.grid;
  const shapes = places.map(([x, y], index): MapShape => {
    const creature = creatures[index] ?? first;
    const side = shownSizeOf(creature) * square;
    const rect = { x: x - side / 2, y: y - side / 2, width: side, height: side };
    return { id: creature.id, kind: "rect", rect, stroke: STROKE, fill: FILL };
  });
  const isHidden = creatures.every(({ kind }) => kind === "monster");
  const isPartlyHidden = !isHidden && creatures.some(({ kind }) => kind === "monster");
  return (
    <>
      <MapOverlay shapes={shapes} layer="above" />
      <div className="map-task">
        <div role="status" className="placing-text">
          <p>
            <strong>
              {creatures.length === 1
                ? t("gm.creatures.placing", { name: first.name })
                : t("gm.creatures.placingMany", { count: creatures.length })}
            </strong>{" "}
            {t(isDragged ? "gm.creatures.placeDrop" : "gm.creatures.placeHelp")}
          </p>
          <p className="placing-note">
            {t(
              isHidden
                ? "gm.creatures.startsHidden"
                : isPartlyHidden
                  ? "gm.creatures.startsMixed"
                  : "gm.creatures.startsVisible",
            )}
          </p>
        </div>
        {!isDragged && <Button onClick={stopPlacing}>{t("common.cancel")}</Button>}
      </div>
    </>
  );
}
