import type { Point, Scene } from "@lucerna/schema";
import { addRoom } from "@lucerna/table";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Icon } from "../../../../components/icons.tsx";
import type { MapDragEvent, MapShape } from "../../../../rendering/map-view.ts";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { rectBetween } from "../../../selection.ts";
import { useShortcuts } from "../../../shortcuts.ts";
import { aim } from "../../aim.ts";
import { describeAim } from "../../describe.ts";
import { useEditor, useToolHistory } from "../../editor-context.ts";
import { snapSign } from "../../elements.ts";
import { newId } from "../../new-id.ts";
import type { EditorTool } from "../../tools.ts";
import { useLive } from "../../use-live.ts";
import { usePointer, type Aimed } from "../../use-pointer.ts";

const STROKE = { color: "#ffb020", width: 2.5, dash: [8, 5] } as const;
const FILL = { color: "#ffb020", alpha: 0.12 } as const;
const LABEL_OFFSET = [0, -24] as const;

function Room({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say } = useEditor();
  const [corner, setCorner, readCorner] = useLive<Point | null>(null);
  const aimAt = (pointer: Aimed) =>
    aim(scene, pointer.position, {
      scale,
      isSnapping: pointer.isSnapping,
      isTouch: pointer.type === "touch",
    });
  const stop = () => {
    setCorner(null);
    editing.preview(null);
  };
  const show = (from: Point, to: Point) => editing.preview(addRoom(scene, from, to, newId));
  const finish = (from: Point, to: Point) => {
    stop();
    const result = editing.commit(scene, addRoom(scene, from, to, newId));
    if (result === "sent") say(t("gm.editor.room.done", sizeBetween(from, to)));
  };
  const sizeBetween = ([ax, ay]: Point, [bx, by]: Point) => ({
    width: Math.round((Math.abs(ax - bx) / scene.grid.size) * 10) / 10,
    height: Math.round((Math.abs(ay - by) / scene.grid.size) * 10) / 10,
  });
  const followDrag = (pointer: Aimed, { phase, start }: MapDragEvent) => {
    if (phase === "start") return setCorner(aimAt({ ...pointer, position: start }).point);
    const from = readCorner();
    if (phase === "cancelled" || !from) return stop();
    const { point } = aimAt(pointer);
    if (phase === "move") show(from, point);
    else finish(from, point);
  };
  const { pointer, scale } = usePointer(scene, {
    // Two clicks do the same as a drag.
    onPress: (pressed) => {
      const { point } = aimAt(pressed);
      const from = readCorner();
      if (from) return finish(from, point);
      setCorner(point);
      say(t("gm.editor.room.started"));
    },
    enterName: t("gm.editor.room.enter"),
    onDrag: followDrag,
    onCursor: (cursor) => {
      const target = aimAt(cursor);
      if (corner) show(corner, target.point);
      const size = corner ? `${t("gm.editor.room.size", sizeBetween(corner, target.point))}. ` : "";
      say(size + describeAim(t, target, scene));
    },
  });
  useMapCursor("crosshair");
  useShortcuts([{ keys: ["Escape"], name: t("common.cancel"), run: stop }]);
  useToolHistory(corner ? { undo: stop, redo: null } : null);
  const { preview } = editing;
  const isLeft = useRef(preview);
  useEffect(() => {
    const clear = isLeft.current;
    return () => clear(null);
  }, []);

  const target = pointer && aimAt(pointer);
  const shapes: MapShape[] = [];
  if (corner && target) {
    const rect = rectBetween(corner, target.point);
    shapes.push(
      { id: "room", kind: "rect", rect, stroke: STROKE, fill: FILL },
      { id: "size", kind: "label", position: target.point, offset: LABEL_OFFSET, text: t("gm.editor.room.size", sizeBetween(corner, target.point)), color: "#ffffff" }, // prettier-ignore
    );
  }
  if (target) shapes.push(...snapSign(target.point, target.to, scale));
  return (
    <>
      <MapOverlay shapes={shapes} layer="above" />
      <p>{t("gm.editor.room.help")}</p>
    </>
  );
}

export default {
  id: "room",
  order: 30,
  name: (t) => t("gm.editor.room.name"),
  key: "3",
  icon: (
    <Icon>
      <path d="M5 6h14v12H5z" />
    </Icon>
  ),
  Active: Room,
} satisfies EditorTool;
