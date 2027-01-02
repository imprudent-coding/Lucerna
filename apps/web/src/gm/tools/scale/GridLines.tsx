import type { Grid, ImageSize } from "@lucerna/schema";
import { useMemo, useState } from "react";
import type { MapShape } from "../../../rendering/map-view.ts";
import { useGm } from "../../gm-context.ts";
import { useMapEvents } from "../../map-events.ts";
import { MapOverlay } from "../../MapOverlay.tsx";

/** In pixels of the page: closer lines would cover the map. */
const MIN_DISTANCE = 7;
const LINE = { color: "#ff8a1f", width: 1.5, alpha: 0.9 };
/** So that the lines are seen on any color. */
const BORDER = { color: "#000000", width: 3.5, alpha: 0.35 };

/** The grid in a color of its own, to compare it with the one of the drawing. */
export function GridLines({ grid, image }: { grid: Grid; image: ImageSize }) {
  const { view } = useGm();
  const [scale, setScale] = useState(view?.camera.scale ?? 1);
  useMapEvents({ onCameraChange: (camera) => setScale(camera.scale) });
  // From far away only some of them, always the same number of squares from each other.
  let every = 1;
  while (grid.size * scale * every < MIN_DISTANCE) every *= 5;
  const { width, height } = image;
  const shapes = useMemo(() => {
    const places = (offset: number, length: number) => {
      const step = grid.size * every;
      const first = offset - Math.floor(offset / grid.size) * grid.size;
      return Array.from({ length: Math.ceil((length - first) / step) }, (_, i) => first + i * step);
    };
    const lines = [
      ...places(grid.offsetX, width).map((x) => ({ id: `x${x}`, points: [[x, 0], [x, height]] as const })), // prettier-ignore
      ...places(grid.offsetY, height).map((y) => ({ id: `y${y}`, points: [[0, y], [width, y]] as const })), // prettier-ignore
    ];
    return [BORDER, LINE].flatMap((stroke) =>
      lines.map(({ id, points }): MapShape => ({
        id: `${id}${stroke.color}`,
        kind: "line",
        points,
        stroke,
      })),
    );
  }, [grid, every, width, height]);
  return <MapOverlay shapes={shapes} />;
}
