import type { Exploration } from "@lucerna/schema";
import { useLayoutEffect, useMemo } from "react";
import { useGm } from "../gm-context.ts";
import { toFogMarks } from "./fog.ts";

/** Draws the fog that the GM painted, in place of what was drawn before. */
export function FogDrawing({
  exploration,
  isStrong,
}: {
  exploration: Exploration | undefined;
  isStrong: boolean;
}) {
  const { view } = useGm();
  const { cellSize = 1, columns = 1, rows = 1, covered, revealed } = exploration ?? {};
  // The places that the party explores change often, and are not drawn.
  const marks = useMemo(
    () => toFogMarks({ cellSize, columns, rows, covered, revealed }, isStrong),
    [cellSize, columns, rows, covered, revealed, isStrong],
  );
  const hasMarks = marks !== null;
  useLayoutEffect(() => {
    if (view && hasMarks) return () => view.markFog(null);
  }, [view, hasMarks]);
  useLayoutEffect(() => {
    if (marks) view?.markFog(marks);
  }, [view, marks]);
  return null;
}

/** While no tool paints it. */
export function FogOnMap() {
  const { state, scene, modeId, isPlayPaused } = useGm();
  const exploration = state.explorations.find(({ sceneId }) => sceneId === scene?.id);
  if (modeId === "fog" || isPlayPaused) return null;
  return <FogDrawing exploration={exploration} isStrong={false} />;
}
