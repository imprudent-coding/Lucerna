import type { Area } from "@lucerna/schema";
import { useGm } from "../gm-context.ts";

/** The part of the map that the players' screen shows, which the view of the GM never changes. */
export function useFraming() {
  const { state, scene, view, send } = useGm();
  const shown = state.scene;
  const frame = (area: Area | null) => {
    if (shown) void send({ type: "set_framing", sceneId: shown.id, area });
  };
  return {
    /** Null for the whole map. */
    area: state.session.framing ?? null,
    /** The scene on this map is the one of the players, so an area can be taken from it. */
    isHere: shown !== undefined && shown.id === scene?.id,
    frame,
    showWholeMap: () => {
      if (state.session.framing) frame(null);
    },
    frameView: () => {
      if (!view || !shown) return;
      const { x, y, width, height } = view.visibleRect;
      const isWhole = width >= shown.image.width && height >= shown.image.height;
      frame(isWhole ? null : { x, y, width, height });
    },
  };
}
