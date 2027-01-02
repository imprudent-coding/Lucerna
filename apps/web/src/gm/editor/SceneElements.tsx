import type { Scene } from "@lucerna/schema";
import { useMemo } from "react";
import { MapOverlay } from "../MapOverlay.tsx";
import { shapesOf } from "./elements.ts";

/** What is not in the image, such as the walls. Discreet and under the tokens, except in the editor. */
export function SceneElements({ scene, isEditing }: { scene: Scene; isEditing: boolean }) {
  const look = isEditing ? "editor" : "play";
  const { walls, openings } = scene;
  const shapes = useMemo(() => shapesOf({ walls, openings }, look), [walls, openings, look]);
  return <MapOverlay shapes={shapes} layer={isEditing ? "above" : "below"} />;
}
