import { crossesItself, distance } from "@lucerna/engine";
import type { Point, Scene } from "@lucerna/schema";
import type { Snapped } from "@lucerna/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/buttons.tsx";
import { Icon } from "../../../../components/icons.tsx";
import { useNotify } from "../../../../components/notifications.tsx";
import { useIsLightShown } from "../../../../map/light-switch.ts";
import type { MapDragEvent, MapShape } from "../../../../rendering/map-view.ts";
import { AmbientLightButtons } from "../../../AmbientLight.tsx";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { rectBetween } from "../../../selection.ts";
import { useShortcuts } from "../../../shortcuts.ts";
import { aim } from "../../aim.ts";
import { describeAim, describeLength, describePoint } from "../../describe.ts";
import { useEditor, useToolHistory } from "../../editor-context.ts";
import { refusalSign, snapSign } from "../../elements.ts";
import { LightNote } from "../../LightSettings.tsx";
import { newId } from "../../new-id.ts";
import { roomsOf } from "../../rooms.ts";
import type { EditorTool } from "../../tools.ts";
import { useLive } from "../../use-live.ts";
import { usePointer, type Aimed } from "../../use-pointer.ts";
import { addZone, isSameOutline, outlinesOf, sideCrosses, zoneProblem } from "../../zones.ts";

const WAYS = ["draw", "room"] as const;
type Way = (typeof WAYS)[number];
type Problem = "crosses" | "flat" | "noRoom" | "alreadyZone";

/** As with the pen: a click this near to the first or the last corner ends, in pixels of the page. */
const ON_CORNER = { usual: 5, touch: 18 };
/** In squares. */
const MAX_ON_CORNER = 0.5;
const SAME = 1e-6;
const COLOR = "#ffb020";
const EDGE = "#15120f";
const FILL = { color: COLOR, alpha: 0.18 } as const;
const LABEL_OFFSET = [0, -24] as const;

/** A corner, and where it was clicked: the second click of a double click is there. */
interface Corner {
  readonly point: Point;
  readonly clicked: Point;
}

function Zones({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say, focusMap } = useEditor();
  const notify = useNotify();
  const isLightShown = useIsLightShown();
  const [way, setWay] = useState<Way>("draw");
  const [corners, setCorners, readCorners] = useLive<readonly Corner[]>([]);
  /** Corners taken away, the last one at the end. */
  const [removed, setRemoved, readRemoved] = useLive<readonly Corner[]>([]);
  const [rect, setRect, readRect] = useLive<{ readonly from: Point; readonly to: Point } | null>(null); // prettier-ignore
  const findRoom = useMemo(
    () => (way === "room" ? roomsOf(scene.walls) : () => null),
    [scene.walls, way],
  );
  /** The other zones attract as the walls do, so that two can have a side in common. */
  const attracting = useMemo(
    () => ({ ...scene, walls: [...scene.walls, ...outlinesOf(scene.zones)] }),
    [scene],
  );
  const readPoints = () => readCorners().map(({ point }) => point);

  const refuse = (problem: Problem) => {
    const text = t(`gm.editor.zones.${problem}`);
    notify.info(text, "editor");
    say(text);
  };
  const clear = () => {
    setCorners([]);
    setRemoved([]);
  };
  const save = (polygon: readonly Point[]): boolean => {
    const problem = zoneProblem(polygon);
    if (problem) {
      refuse(problem);
      return false;
    }
    if (editing.commit(scene, addZone(scene, newId(), polygon)) !== "sent") return false;
    say(t("gm.editor.zones.done"));
    return true;
  };
  /** What cannot be saved stays there to be corrected. */
  const finish = () => {
    if (save(readPoints())) clear();
  };
  const leave = () => {
    const points = readPoints();
    if (points.length === 0) return;
    if (zoneProblem(points) === null) return finish();
    clear();
    say(t("gm.editor.select.cancelled"));
  };

  const isOn = ({ position, type }: Aimed, { point, clicked }: Corner) => {
    // The cursor of the keyboard is where it was said to be.
    if (type === "key") return false;
    const reach =
      type === "touch"
        ? Math.max(ON_CORNER.usual, Math.min(ON_CORNER.touch, MAX_ON_CORNER * scene.grid.size * scale)) // prettier-ignore
        : ON_CORNER.usual;
    return [point, clicked].some((place) => distance(place, position) * scale <= reach);
  };
  const aimAt = (pointer: Aimed): Snapped => {
    const corners = readCorners();
    const ends = [corners.at(-1), corners[0]].filter((corner) => corner !== undefined);
    const end = ends.find((corner) => isOn(pointer, corner));
    if (end) return { point: end.point, to: "corner" };
    const snap = (isSnapping: boolean) =>
      aim(attracting, pointer.position, {
        scale,
        isSnapping,
        isTouch: pointer.type === "touch",
        straightFrom: pointer.isStraight ? corners.at(-1)?.point : undefined,
      });
    const snapped = snap(pointer.isSnapping);
    const isOnEnd = ends.some(({ point }) => distance(point, snapped.point) < SAME);
    return isOnEnd && pointer.type !== "key" ? snap(false) : snapped;
  };
  const place = (pointer: Aimed) => {
    const points = readPoints();
    const target = aimAt(pointer);
    const isOnEnd = [points[0], points.at(-1)].some((end) => end && distance(end, target.point) < SAME); // prettier-ignore
    if (isOnEnd) {
      // A double click for the first corner is not the end yet.
      if (points.length > 1) finish();
      return;
    }
    if (sideCrosses(points, target.point)) return refuse("crosses");
    const [x, y] = pointer.position;
    setCorners([...readCorners(), { point: target.point, clicked: [x, y] }]);
    setRemoved([]);
    const count = points.length + 1;
    say(t("gm.editor.pen.placed", { count, place: describeAim(t, target, scene) }));
  };
  const roomAt = (pointer: Aimed): { room: Point[] | null; problem: Problem | null } => {
    const room = findRoom([...pointer.position]);
    if (!room) return { room, problem: "noRoom" };
    const isThere = scene.zones.some(({ polygon }) => isSameOutline(polygon, room));
    return { room, problem: isThere ? "alreadyZone" : zoneProblem(room) };
  };
  const fillRoom = (pointer: Aimed) => {
    const { room, problem } = roomAt(pointer);
    if (problem) refuse(problem);
    else if (room) save(room);
  };

  const cornersOf = ({ from: [ax, ay], to: [bx, by] }: { from: Point; to: Point }): Point[] => [
    [ax, ay],
    [bx, ay],
    [bx, by],
    [ax, by],
  ];
  const stopRect = () => {
    setRect(null);
    editing.preview(null);
  };
  const followDrag = (pointer: Aimed, { phase, start }: MapDragEvent) => {
    if (way === "room") {
      if (phase === "end") fillRoom(pointer);
      return;
    }
    if (phase === "start") {
      if (readCorners().length > 0) return;
      const { point } = aimAt({ ...pointer, position: start });
      return setRect({ from: point, to: point });
    }
    const drawn = readRect();
    if (phase === "cancelled") return stopRect();
    if (!drawn) {
      // With some corners already put, a drag leads to the next one, as with the pen.
      if (phase === "end") place(pointer);
      return;
    }
    const next = { from: drawn.from, to: aimAt(pointer).point };
    const polygon = cornersOf(next);
    if (phase === "move") {
      setRect(next);
      editing.preview(zoneProblem(polygon) === null ? addZone(scene, "preview", polygon) : null);
      return;
    }
    stopRect();
    // An uncertain click: it is the first corner.
    if (zoneProblem(polygon)) place({ ...pointer, position: start });
    else save(polygon);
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
    const place = describePoint(t, last.point, scene);
    say(t("gm.editor.pen.placed", { count: readCorners().length, place }));
  };
  const { pointer, scale } = usePointer(scene, {
    onPress: (pressed) => (way === "room" ? fillRoom(pressed) : place(pressed)),
    onEnter: () => {
      if (readCorners().length > 0) finish();
    },
    enterName: t("gm.editor.zones.enter"),
    onDrag: followDrag,
    onCursor: (cursor) => {
      if (way === "room") {
        const { problem } = roomAt(cursor);
        const text = problem ? t(`gm.editor.zones.${problem}`) : t("gm.editor.zones.roomHere");
        return say(`${describePoint(t, cursor.position, scene)}. ${text}`);
      }
      const target = aimAt(cursor);
      const last = readPoints().at(-1);
      const length = last ? `${describeLength(t, distance(last, target.point), scene)}. ` : "";
      const problem = sideCrosses(readPoints(), target.point) ? `${t("gm.editor.zones.crosses")} ` : ""; // prettier-ignore
      say(problem + length + describeAim(t, target, scene));
    },
  });

  const chooseWay = (next: Way) => {
    leave();
    setWay(next);
    say(t(`gm.editor.zones.way.${next}`));
    focusMap();
  };
  useMapCursor("crosshair");
  const isOpen = corners.length > 0;
  const cancel = () => {
    if (readRect()) stopRect();
    // Many corners are not lost for a side that crosses another: it can be taken back.
    else if (readCorners().length > 2) finish();
    else leave();
  };
  useShortcuts([
    {
      keys: ["T"],
      name: t("gm.editor.zones.nextWay"),
      run: () => chooseWay(way === "draw" ? "room" : "draw"),
    },
    { keys: ["Escape"], name: t("gm.editor.zones.escape"), run: cancel },
    { keys: ["Backspace", "Delete"], name: t("gm.editor.pen.removeLast"), run: removeLast },
  ]);
  const unfinished = { undo: removeLast, redo: removed.length > 0 ? putBack : null };
  useToolHistory(rect ? { undo: stopRect, redo: null } : isOpen ? unfinished : null);

  // Another tool, another scene and the end of the editor keep what was drawn, if it is a zone.
  const atEnd = useRef(() => {});
  useEffect(() => {
    atEnd.current = () => {
      editing.preview(null);
      leave();
    };
  });
  useEffect(() => () => atEnd.current(), []);

  const target = pointer && way === "draw" ? aimAt(pointer) : null;
  const points = corners.map(({ point }) => point);
  const last = points.at(-1);
  const shapes: MapShape[] = [];
  const outline = (drawn: readonly Point[]) => {
    const line = [...drawn, ...drawn.slice(0, 1)];
    if (drawn.length > 2 && !crossesItself(drawn)) {
      shapes.push({ id: "fill", kind: "polygon", points: drawn, fill: FILL });
    }
    shapes.push(
      { id: "closing-edge", kind: "line", points: line, stroke: { color: EDGE, width: 4, alpha: 0.5 } }, // prettier-ignore
      { id: "closing", kind: "line", points: line, stroke: { color: COLOR, width: 2, dash: [8, 5] } }, // prettier-ignore
    );
  };
  if (rect && target) {
    const { width, height } = rectBetween(rect.from, target.point);
    const size = scene.grid.size;
    const text = t("gm.editor.room.size", { width: Math.round((width / size) * 10) / 10, height: Math.round((height / size) * 10) / 10 }); // prettier-ignore
    shapes.push({ id: "size", kind: "label", position: target.point, offset: LABEL_OFFSET, text, color: "#ffffff" }); // prettier-ignore
  } else if (way === "draw") {
    const isCrossing = target !== null && sideCrosses(points, target.point);
    const isNew = target && points.every((point) => distance(point, target.point) > SAME);
    if (isOpen) outline(isNew && !isCrossing ? [...points, target.point] : points);
    if (points.length > 1) {
      shapes.push(
        { id: "edge", kind: "line", points, stroke: { color: EDGE, width: 7.5 } },
        { id: "line", kind: "line", points, stroke: { color: COLOR, width: 4 } },
      );
    }
    for (const [index, position] of points.entries()) {
      shapes.push({ id: `corner${index}`, kind: "point", position, radius: 4, fill: { color: "#ffffff" }, stroke: { color: EDGE, width: 2 } }); // prettier-ignore
    }
    if (target && isCrossing) {
      shapes.push(...refusalSign(target.point, t("gm.editor.zones.crosses"), scale));
    } else if (target && last && isNew) {
      const text = describeLength(t, distance(last, target.point), scene);
      shapes.push({ id: "length", kind: "label", position: target.point, offset: LABEL_OFFSET, text, color: "#ffffff" }); // prettier-ignore
    }
    if (target && !isCrossing) shapes.push(...snapSign(target.point, target.to, scale));
  }
  if (rect && target) shapes.push(...snapSign(target.point, target.to, scale));
  if (way === "room" && pointer) {
    const position: Point = [...pointer.position];
    const { room, problem } = roomAt(pointer);
    if (room && !problem) outline(room);
    else if (problem === "noRoom") shapes.push(...refusalSign(position, t("gm.editor.zones.noRoomShort"), scale)); // prettier-ignore
    if (pointer.type === "key") shapes.push(...snapSign(position, "grid", scale));
  }

  const help = way === "room" ? "helpRoom" : isOpen ? "helpOpen" : "help";
  return (
    <>
      <MapOverlay shapes={shapes} layer="above" />
      <p>{t("gm.editor.zones.what")}</p>
      {!isLightShown && <LightNote isDay={false} isHidden />}
      <div className="editor-pairs" role="group" aria-label={t("gm.editor.zones.ways")}>
        {WAYS.map((value) => (
          <Button
            key={value}
            aria-pressed={value === way}
            aria-keyshortcuts="T"
            onClick={() => chooseWay(value)}
          >
            {t(`gm.editor.zones.way.${value}`)}
          </Button>
        ))}
      </div>
      <p>{t(`gm.editor.zones.${help}`)}</p>
      {way === "draw" && (
        <div className="editor-actions">
          <Button isBlocked={corners.length < 3} onClick={finish}>
            {t("gm.editor.zones.finish")}
          </Button>
          <Button isBlocked={!isOpen} onClick={removeLast}>
            {t("gm.editor.pen.removeLast")}
          </Button>
        </div>
      )}
      <AmbientLightButtons scene={scene} onChosen={say} />
    </>
  );
}

export default {
  id: "zones",
  order: 60,
  name: (t) => t("gm.editor.zones.name"),
  key: "6",
  icon: (
    <Icon>
      <path d="M3.5 11.5L12 4.5l8.5 7M6 10v9.5h12V10" />
    </Icon>
  ),
  Active: Zones,
} satisfies EditorTool;
