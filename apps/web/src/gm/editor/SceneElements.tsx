import type { Scene } from "@lucerna/schema";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useGm } from "../gm-context.ts";
import { useMapEvents } from "../map-events.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { placesOfNames, shapesOf, shapesOfLights, shapesOfZones } from "./elements.ts";

/**
 * What is not in the image, such as the walls. Discreet and under the tokens, except in the editor. Lights
 * and zones are only there: in play what they do to the map is enough.
 */
export function SceneElements({ scene, isEditing }: { scene: Scene; isEditing: boolean }) {
  return isEditing ? <EditedElements scene={scene} /> : <PlayedElements scene={scene} />;
}

function PlayedElements({ scene: { walls, openings } }: { scene: Scene }) {
  const shapes = useMemo(() => shapesOf({ walls, openings }, "play"), [walls, openings]);
  return <MapOverlay shapes={shapes} layer="below" />;
}

function EditedElements({ scene: { walls, openings, lights, zones } }: { scene: Scene }) {
  const { t } = useTranslation();
  const { view } = useGm();
  const [scale, setScale] = useState(view?.camera.scale ?? 1);
  useMapEvents({ onCameraChange: (camera) => setScale(camera.scale) });
  const text = t("gm.editor.zones.label");
  const places = useMemo(() => placesOfNames(zones, walls), [zones, walls]);
  const named = useMemo(() => shapesOfZones(zones, { text, scale, places }), [zones, text, scale, places]); // prettier-ignore
  const lines = useMemo(() => shapesOf({ walls, openings }, "editor"), [walls, openings]);
  // In one drawing: of more, the one that was last empty would go over the others.
  const shapes = useMemo(() => [...named, ...lines, ...shapesOfLights(lights)], [named, lines, lights]); // prettier-ignore
  return <MapOverlay shapes={shapes} layer="above" />;
}
