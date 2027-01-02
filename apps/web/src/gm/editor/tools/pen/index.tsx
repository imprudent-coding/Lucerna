import { distance } from "@lucerna/engine";
import type { Point, Scene } from "@lucerna/schema";
import { addWall, type Snapped } from "@lucerna/table";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/buttons.tsx";
import { Icon } from "../../../../components/icons.tsx";
import type { MapDragEvent, MapShape } from "../../../../rendering/map-view.ts";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { useShortcuts } from "../../../shortcuts.ts";
import { aim } from "../../aim.ts";
import { describeAim, describeLength, describePoint } from "../../describe.ts";
import { useEditor, useToolHistory } from "../../editor-context.ts";
import { snapSign } from "../../elements.ts";
import { newId } from "../../new-id.ts";
import type { EditorTool } from "../../tools.ts";
import { useLive } from "../../use-live.ts";
import { usePointer, type Aimed, type Pointer } from "../../use-pointer.ts";

/** A click this near to a place is on it, in pixels of the page at every zoom. */
const SAME_PLACE = { mouse: 6, pen: 6, touch: 12 };
const LINE = { color: "#ffb020", width: 4 };
const EDGE = { color: "#15120f", width: 7.5 };
const NEXT = { color: "#ffb020", width: 2.5, dash: [8, 5] } as const;
const NEXT_EDGE = { color: "#15120f", width: 5, alpha: 0.6 };
const LABEL_OFFSET = [0, -24] as const;

function Pen({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say } = useEditor();
  const [points, setPoints, readPoints] = useLive<readonly Point[]>([]);
  /** Corners taken away, the last one at the end. */
  const [removed, setRemoved, readRemoved] = useLive<readonly Point[]>([]);
  const dragged = useRef({ isFirst: false });
  /** Where each corner was clicked: the second click of a double click is there, not where it snapped. */
  const [, setClicked, readClicked] = useLive<ReadonlyMap<Point, Point>>(new Map());
  const remember = (corner: Point, [x, y]: Pointer["position"]) =>
    setClicked(new Map(readClicked()).set(corner, [x, y]));

  const clear = () => {
    setPoints([]);
    setRemoved([]);
    setClicked(new Map());
  };
  const finish = (corners = readPoints()) => {
    if (corners.length > 1) {
      // What was drawn stays there to try again.
      if (editing.commit(scene, addWall(scene, corners, newId())) === "refused") {
        setPoints(corners);
        return;
      }
      say(t("gm.editor.pen.done"));
    } else if (corners.length === 1) say(t("gm.editor.select.cancelled"));
    clear();
  };
  /**
   * The corners of the drawing do not attract: a click near them is another corner, and only a click
   * on the first or on the last one ends the wall.
   */
  const snapAt = (pointer: Aimed, isSnapping = pointer.isSnapping) =>
    aim(scene, pointer.position, {
      scale,
      isSnapping,
      isTouch: pointer.type === "touch",
      straightFrom: pointer.isStraight ? readPoints().at(-1) : undefined,
    });
  const isNear = ({ position, type }: Aimed, place: Point | undefined) =>
    // The cursor of the keyboard is where it was said to be.
    type !== "key" && place !== undefined && distance(place, position) * scale <= SAME_PLACE[type];
  /**
   * A click where the last one was, as the second of a double click. Not on the corner as it is drawn:
   * snapping can take it on the way to the next one.
   */
  const isOnLast = (pointer: Aimed) => {
    const last = readPoints().at(-1);
    return last !== undefined && isNear(pointer, readClicked().get(last));
  };
  /** Here the GM comes back later, and aims at what is drawn. */
  const isOnFirst = (pointer: Aimed) => {
    const [first, , third] = readPoints();
    if (!first || !third) return false;
    return isNear(pointer, first) || isNear(pointer, readClicked().get(first));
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
  const place = (pointer: Aimed) => {
    const points = readPoints();
    const target = aimAt(pointer);
    const [first, last] = [points[0], points.at(-1)];
    if (last && isSame(target.point, last)) return finish();
    if (first && isSame(target.point, first)) {
      return finish(points.length > 2 ? [...points, first] : points);
    }
    remember(target.point, pointer.position);
    setPoints([...points, target.point]);
    setRemoved([]);
    say(
      t("gm.editor.pen.placed", {
        count: points.length + 1,
        place: describeAim(t, target, scene),
      }),
    );
  };
  const followDrag = (pointer: Aimed, { phase, start }: MapDragEvent) => {
    if (phase === "start") {
      dragged.current.isFirst = readPoints().length === 0;
      if (!dragged.current.isFirst) return;
      const { point } = aimAt({ ...pointer, position: start });
      remember(point, start);
      setPoints([point]);
      return;
    }
    if (phase === "cancelled" && dragged.current.isFirst) clear();
    if (phase !== "end") return;
    const last = readPoints().at(-1);
    // An uncertain click: the first corner is enough.
    const isStill = last && (isOnLast(pointer) || isSame(snapAt(pointer).point, last));
    if (!(dragged.current.isFirst && isStill)) place(pointer);
  };
  const removeLast = () => {
    const points = readPoints();
    const last = points.at(-1);
    if (!last) return;
    setPoints(points.slice(0, -1));
    setRemoved(points.length > 1 ? [...readRemoved(), last] : []);
    say(t("gm.editor.pen.removed", { count: points.length - 1 }));
  };
  const putBack = () => {
    const last = readRemoved().at(-1);
    if (!last) return;
    setPoints([...readPoints(), last]);
    setRemoved(readRemoved().slice(0, -1));
    const place = describePoint(t, last, scene);
    say(t("gm.editor.pen.placed", { count: readPoints().length, place }));
  };
  const { pointer, scale } = usePointer(scene, {
    onPress: place,
    onEnter: () => finish(),
    enterName: t("gm.editor.pen.enter"),
    onDrag: followDrag,
    onCursor: (cursor) => {
      const target = aimAt(cursor);
      const last = readPoints().at(-1);
      const length = last ? `${describeLength(t, distance(last, target.point), scene)}. ` : "";
      say(length + describeAim(t, target, scene));
    },
  });

  useMapCursor("crosshair");
  const isOpen = points.length > 0;
  useShortcuts([
    { keys: ["Escape"], name: t("gm.editor.pen.escape"), run: () => finish() },
    { keys: ["Backspace", "Delete"], name: t("gm.editor.pen.removeLast"), run: removeLast },
  ]);
  useToolHistory(isOpen ? { undo: removeLast, redo: removed.length > 0 ? putBack : null } : null);

  // Another tool, another scene and the end of the editor keep what was drawn.
  const leave = useRef(finish);
  useEffect(() => {
    leave.current = finish;
  });
  useEffect(() => () => leave.current(), []);

  const line = useMemo(
    (): MapShape[] =>
      points.length < 2
        ? points.map((position) => ({ id: "first", kind: "point", position, radius: 5, fill: LINE, stroke: EDGE_THIN })) // prettier-ignore
        : [
            { id: "edge", kind: "line", points, stroke: EDGE },
            { id: "line", kind: "line", points, stroke: LINE },
            ...points.map((position, index): MapShape => ({ id: `corner${index}`, kind: "point", position, radius: 4, fill: { color: "#ffffff" }, stroke: EDGE_THIN })), // prettier-ignore
          ],
    [points],
  );
  const target = pointer && aimAt(pointer);
  const next: MapShape[] = [];
  const last = points.at(-1);
  if (target) {
    if (last) {
      const ends = [last, target.point];
      next.push(
        { id: "next-edge", kind: "line", points: ends, stroke: NEXT_EDGE },
        { id: "next", kind: "line", points: ends, stroke: NEXT },
      );
      if (distance(last, target.point) > 0) {
        const text = describeLength(t, distance(last, target.point), scene);
        next.push({ id: "length", kind: "label", position: target.point, offset: LABEL_OFFSET, text, color: "#ffffff" }); // prettier-ignore
      }
    }
    next.push(...snapSign(target.point, target.to, scale));
  }
  return (
    <>
      <MapOverlay shapes={line} layer="above" />
      <MapOverlay shapes={next} layer="above" />
      <p>{t(isOpen ? "gm.editor.pen.helpOpen" : "gm.editor.pen.help")}</p>
      <div className="editor-actions">
        <Button isBlocked={points.length < 2} onClick={() => finish()}>
          {t("gm.editor.pen.finish")}
        </Button>
        <Button isBlocked={!isOpen} onClick={removeLast}>
          {t("gm.editor.pen.removeLast")}
        </Button>
      </div>
    </>
  );
}

const isSame = (a: Point, b: Point) => distance(a, b) < 1e-6;
const EDGE_THIN = { color: "#15120f", width: 2 };

export default {
  id: "pen",
  order: 20,
  name: (t) => t("gm.editor.pen.name"),
  key: "2",
  icon: (
    <Icon>
      <path d="M4 20l1.2-4.6L16.5 4.1l3.4 3.4L8.6 18.8zM14 6.6l3.4 3.4" />
    </Icon>
  ),
  Active: Pen,
} satisfies EditorTool;
