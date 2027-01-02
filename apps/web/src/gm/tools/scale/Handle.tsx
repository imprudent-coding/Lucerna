import type { Point } from "@lucerna/engine";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { useGm } from "../../gm-context.ts";
import { useMapEvents } from "../../map-events.ts";

const STEPS: Partial<Record<string, Point>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};
/** In pixels of the page, around the point. A finger needs more. */
const REACH = { mouse: 14, pen: 14, touch: 28 };

/** The point near the pointer, or -1. */
export function findHandle(
  points: readonly Point[],
  at: Point,
  scale: number,
  pointerType: keyof typeof REACH,
): number {
  const distances = points.map(([x, y]) => Math.hypot(x - at[0], y - at[1]) * scale);
  const nearest = Math.min(...distances);
  return nearest <= REACH[pointerType] ? distances.indexOf(nearest) : -1;
}

/**
 * A point to move over the map. The pointer drags it with the events of the map, which go through it;
 * the arrow keys move it by one pixel of the image, or by ten with Shift.
 */
export function Handle({
  label,
  position,
  onMove,
}: {
  label: string;
  position: Point;
  onMove: (to: Point) => void;
}) {
  const { t } = useTranslation();
  const { view } = useGm();
  const element = useRef<HTMLButtonElement>(null);
  const place = () => {
    const button = element.current;
    const parent = button?.offsetParent;
    if (!button || !parent || !view) return;
    const [x, y] = view.toClient(position);
    const { left, top } = parent.getBoundingClientRect();
    button.style.translate = `${x - left}px ${y - top}px`;
  };
  useLayoutEffect(place);
  useMapEvents({ onCameraChange: place });

  const move = (event: KeyboardEvent) => {
    const step = STEPS[event.key];
    if (!step || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    const length = event.shiftKey ? 10 : 1;
    onMove([position[0] + step[0] * length, position[1] + step[1] * length]);
  };
  return (
    <button
      ref={element}
      type="button"
      className="map-handle"
      aria-label={label}
      aria-description={t("gm.scale.handleHelp")}
      onKeyDown={move}
    />
  );
}
