import type { Point } from "@lucerna/engine";

interface Size {
  readonly width: number;
  readonly height: number;
}

/** From the point that the label is about, and around the pointer. A finger covers more. */
const GAP = { mouse: 22, touch: 48 };
/** From the sides of the map. */
const MARGIN = 8;

const clamp = (value: number, max: number) =>
  Math.min(Math.max(value, MARGIN), Math.max(max - MARGIN, MARGIN));

/**
 * The top left corner of the label, in pixels of the map area: beside `target`, or at the side of the
 * area if that is out of view, and never on the pointer.
 */
export function placeLabel(
  target: Point,
  label: Size,
  area: Size,
  pointer: { readonly at: Point; readonly isTouch: boolean } | null,
): Point {
  const gap = pointer?.isTouch ? GAP.touch : GAP.mouse;
  const x = clamp(target[0], area.width);
  const y = clamp(target[1], area.height);
  const avoided: Point[] = pointer ? [[x, y], pointer.at] : [[x, y]];
  // As far as the gap, but for the rounding.
  const isFree = ([left, top]: Point) =>
    avoided.every(
      ([px, py]) =>
        px <= left - gap + 1 ||
        px >= left + label.width + gap - 1 ||
        py <= top - gap + 1 ||
        py >= top + label.height + gap - 1,
    );
  const inArea = ([left, top]: Point): Point => [
    clamp(left, area.width - label.width),
    clamp(top, area.height - label.height),
  ];
  const middle: Point = [x - label.width / 2, y - label.height / 2];
  const places: Point[] = [
    [middle[0], y - gap - label.height],
    [middle[0], y + gap],
    [x + gap, middle[1]],
    [x - gap - label.width, middle[1]],
  ];
  if (pointer) {
    // It is near the point, but not on it.
    places.push([middle[0], pointer.at[1] - gap - label.height], [middle[0], pointer.at[1] + gap]);
  }
  const inside = places.map(inArea);
  return inside.find(isFree) ?? inside[0] ?? middle;
}
