import { distance } from "@lucerna/engine";
import type { Point, Scene } from "@lucerna/schema";
import type { Snapped } from "@lucerna/table";
import { useTranslation } from "react-i18next";
import { aim } from "./aim.ts";
import { describeAim, describePoint } from "./describe.ts";
import { useEditor } from "./editor-context.ts";
import { useLive } from "./use-live.ts";
import type { Aimed, Pointer } from "./use-pointer.ts";

/** A click this near to a place is on it, in pixels of the page at every zoom. */
const SAME_PLACE = { mouse: 6, pen: 6, touch: 12 };

/** A corner, and where it was clicked: the second click of a double click is there, not where it snapped. */
export interface Corner {
  readonly point: Point;
  readonly clicked: Point;
}

const isSame = (a: Point, b: Point) => distance(a, b) < 1e-6;

/**
 * What the pen and the tool of the zones have in common: the corners put one by one, where a click ends
 * them, and those taken away and put back. `attracting` has the walls that corners snap to.
 */
export function useOutline(
  scene: Scene,
  attracting: Pick<Scene, "image" | "walls" | "grid">,
  initial: readonly Corner[] = [],
) {
  const { t } = useTranslation();
  const { say } = useEditor();
  const [corners, setCorners, readCorners] = useLive<readonly Corner[]>(initial);
  /** The last one at the end. */
  const [removed, setRemoved, readRemoved] = useLive<readonly Corner[]>([]);
  const readPoints = () => readCorners().map(({ point }) => point);

  /**
   * The corners of the drawing do not attract: a click near them is another corner, and only a click
   * on the first or on the last one is the end.
   */
  const snapAt = (pointer: Aimed, isSnapping = pointer.isSnapping) =>
    aim(attracting, pointer.position, {
      scale: pointer.scale,
      isSnapping,
      isTouch: pointer.type === "touch",
      straightFrom: pointer.isStraight ? readPoints().at(-1) : undefined,
    });
  const isNear = ({ position, type, scale }: Aimed, place: Point) =>
    // The cursor of the keyboard is where it was said to be.
    type !== "key" && distance(place, position) * scale <= SAME_PLACE[type];
  /**
   * A click where the last one was, as the second of a double click. Not on the corner as it is drawn:
   * snapping can take it on the way to the next one.
   */
  const isOnLast = (pointer: Aimed) => {
    const last = readCorners().at(-1);
    return last !== undefined && isNear(pointer, last.clicked);
  };
  /** Here the GM comes back later, and aims at what is drawn. */
  const isOnFirst = (pointer: Aimed) => {
    const [first, , third] = readCorners();
    return (
      first !== undefined &&
      third !== undefined &&
      (isNear(pointer, first.point) || isNear(pointer, first.clicked))
    );
  };
  const aimAt = (pointer: Aimed): Snapped => {
    const [first, last] = [readPoints()[0], readPoints().at(-1)];
    if (last && isOnLast(pointer)) return { point: last, to: "corner" };
    if (first && isOnFirst(pointer)) return { point: first, to: "corner" };
    const snapped = snapAt(pointer);
    const isOnEnd = [first, last].some((corner) => corner && isSame(corner, snapped.point));
    // A line of the grid, or a wall, would take the next corner back there.
    return isOnEnd && pointer.type !== "key" ? snapAt(pointer, false) : snapped;
  };
  /** The corner that is already there, if the pointer is on the first or on the last. */
  const endAt = (point: Point): "first" | "last" | null => {
    const [first, last] = [readPoints()[0], readPoints().at(-1)];
    if (last && isSame(point, last)) return "last";
    return first && isSame(point, first) ? "first" : null;
  };
  const sayPlaced = (place: string) =>
    say(t("gm.editor.pen.placed", { count: readCorners().length, place }));
  const add = (target: Snapped, [x, y]: Pointer["position"]) => {
    setCorners([...readCorners(), { point: target.point, clicked: [x, y] }]);
    setRemoved([]);
    sayPlaced(describeAim(t, target, scene));
  };
  const clear = () => {
    setCorners([]);
    setRemoved([]);
  };
  const removeLast = () => {
    const corners = readCorners();
    const last = corners.at(-1);
    if (!last) return;
    setCorners(corners.slice(0, -1));
    setRemoved(corners.length > 1 ? [...readRemoved(), last] : []);
    say(t("gm.editor.pen.removed", { count: corners.length - 1 }));
  };
  const putBack = () => {
    const last = readRemoved().at(-1);
    if (!last) return;
    setCorners([...readCorners(), last]);
    setRemoved(readRemoved().slice(0, -1));
    sayPlaced(describePoint(t, last.point, scene));
  };
  /** An uncertain click that became a short drag is still on the corner. */
  const isStill = (pointer: Aimed) => {
    const last = readPoints().at(-1);
    return last !== undefined && (isOnLast(pointer) || isSame(snapAt(pointer).point, last));
  };
  return {
    corners,
    readCorners,
    readPoints,
    restore: setCorners,
    aimAt,
    endAt,
    isStill,
    add,
    clear,
    removeLast,
    /** For `useToolHistory`. */
    history:
      corners.length > 0 ? { undo: removeLast, redo: removed.length > 0 ? putBack : null } : null,
  };
}
