import { useId, useLayoutEffect } from "react";
import type { MapShape, ShapeLayer } from "../rendering/map-view.ts";
import { useGm } from "./gm-context.ts";

/**
 * Shapes on the map while it is shown, for what a tool or a panel draws. Keep the same objects for
 * those that did not change, as with 1000 of them only the others cost. `layer` is under the tokens
 * unless it says `above`.
 */
export function MapOverlay({
  shapes,
  layer = "below",
}: {
  shapes: readonly MapShape[];
  layer?: ShapeLayer;
}) {
  const { view } = useGm();
  const id = useId();
  useLayoutEffect(() => () => view?.draw(id, []), [view, id]);
  useLayoutEffect(() => view?.draw(id, shapes, layer), [view, id, shapes, layer]);
  return null;
}
