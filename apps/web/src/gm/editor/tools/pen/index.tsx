import { distance } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import { addWall } from "@lucerna/table";
import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/buttons.tsx";
import { Icon } from "../../../../components/icons.tsx";
import type { MapDragEvent, MapShape } from "../../../../rendering/map-view.ts";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { useShortcuts } from "../../../shortcuts.ts";
import { describeAim, describeLength } from "../../describe.ts";
import { useEditor, useToolHistory } from "../../editor-context.ts";
import { snapSign } from "../../elements.ts";
import { newId } from "../../new-id.ts";
import type { EditorTool } from "../../tools.ts";
import { useOutline } from "../../use-outline.ts";
import { usePointer, type Aimed } from "../../use-pointer.ts";

const LINE = { color: "#ffb020", width: 4 };
const EDGE = { color: "#15120f", width: 7.5 };
const NEXT = { color: "#ffb020", width: 2.5, dash: [8, 5] } as const;
const NEXT_EDGE = { color: "#15120f", width: 5, alpha: 0.6 };
const LABEL_OFFSET = [0, -24] as const;

function Pen({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say } = useEditor();
  const outline = useOutline(scene, scene);
  const { corners, readPoints, aimAt, removeLast } = outline;
  const points = useMemo(() => corners.map(({ point }) => point), [corners]);
  const dragged = useRef({ isFirst: false });

  const finish = (corners = readPoints()) => {
    if (corners.length > 1) {
      // What was drawn stays there to try again.
      if (editing.commit(scene, addWall(scene, corners, newId())) === "refused") return;
      say(t("gm.editor.pen.done"));
    } else if (corners.length === 1) say(t("gm.editor.select.cancelled"));
    outline.clear();
  };
  const place = (pointer: Aimed) => {
    const points = readPoints();
    const target = aimAt(pointer);
    const end = outline.endAt(target.point);
    if (!end) outline.add(target, pointer.position);
    else if (end === "first" && points.length > 2) finish([...points, target.point]);
    else finish();
  };
  const followDrag = (pointer: Aimed, { phase, start }: MapDragEvent) => {
    if (phase === "start") {
      dragged.current.isFirst = readPoints().length === 0;
      if (dragged.current.isFirst) outline.add(aimAt({ ...pointer, position: start }), start);
      return;
    }
    if (phase === "cancelled" && dragged.current.isFirst) outline.clear();
    // An uncertain click: the first corner is enough.
    if (phase === "end" && !(dragged.current.isFirst && outline.isStill(pointer))) place(pointer);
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
  useToolHistory(outline.history);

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
