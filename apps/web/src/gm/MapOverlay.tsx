import type { Point } from "@lucerna/engine";
import { useLayoutEffect, useRef, type ComponentProps } from "react";
import type { MapView } from "../rendering/map-view.ts";
import { useGm } from "./gm-context.ts";
import { useMapEvents } from "./map-events.ts";

/** The position on the map of a point of the window, such as that of a pointer event. */
export function clientToMap(view: MapView, [x, y]: Point): Point {
  const [left, top] = view.toClient([0, 0]);
  const { scale } = view.camera;
  return [(x - left) / scale, (y - top) / scale];
}

/**
 * SVG shapes over the map, in pixels of the image, for what a tool draws. Lines keep their width at
 * every zoom. With `isCapturing` it takes the pointer instead of the map, to draw by dragging; the
 * wheel and the gestures of the map then do nothing.
 */
export function MapOverlay({
  isCapturing = false,
  children,
  ...props
}: ComponentProps<"svg"> & { isCapturing?: boolean }) {
  const { view } = useGm();
  const svg = useRef<SVGSVGElement>(null);
  const world = useRef<SVGGElement>(null);

  const follow = () => {
    if (!view || !svg.current) return;
    const [x, y] = view.toClient([0, 0]);
    const { left, top } = svg.current.getBoundingClientRect();
    const { scale } = view.camera;
    world.current?.setAttribute("transform", `translate(${x - left} ${y - top}) scale(${scale})`);
  };
  useLayoutEffect(follow);
  useMapEvents({ onCameraChange: follow });

  return (
    <svg
      {...props}
      ref={svg}
      className={isCapturing ? "map-overlay map-overlay-capturing" : "map-overlay"}
    >
      <g ref={world}>{children}</g>
    </svg>
  );
}
