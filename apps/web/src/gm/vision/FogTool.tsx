import type { Point } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import { MAX_STROKE_POINTS, MIN_BRUSH_RADIUS } from "@lucerna/schema";
import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import type { MapShape } from "../../rendering/map-view.ts";
import { squareAt } from "../../rendering/squares.ts";
import { useGm } from "../gm-context.ts";
import { useMapCursor, useMapEvents } from "../map-events.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { isInside, rectBetween } from "../selection.ts";
import { ShortcutList } from "../ShortcutList.tsx";
import { useActiveShortcuts, useShortcuts } from "../shortcuts.ts";
import { ToolPanel } from "../ToolPanel.tsx";
import { roundPoint, type Draft, type FogAction, type PaintFog } from "./fog.ts";
import { FogDrawing } from "./FogOnMap.tsx";
import { useFogPainting } from "./use-fog-painting.ts";
import "./vision.css";

const ACTIONS: readonly FogAction[] = ["cover", "reveal", "erase"];
const SHAPES = ["brush", "rectangle"] as const;
/** Width of the brush, in squares. */
const WIDTHS = [1, 2, 4, 8] as const;
/** Between the points of a stroke, in pixels of the page. */
const MIN_STEP = 3;
/** A shorter side of a rectangle was only an uncertain click, in pixels of the page. */
const MIN_SIDE = 4;

const FOG_STEPS: readonly string[] = ["paint_fog", "clear_fog", "clear_exploration"];
const EDGE = { color: "#15120f", width: 5, alpha: 0.8 } as const;
const LINE = { color: "#ffffff", width: 2 } as const;

const after = <Item,>(list: readonly Item[], item: Item) =>
  list[(list.indexOf(item) + 1) % list.length] ?? item;

export function FogTool() {
  const { scene } = useGm();
  return scene && <FogOf scene={scene} />;
}

function FogOf({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { state, view, setMode } = useGm();
  const [action, setAction] = useState<FogAction>("cover");
  const [shape, setShape] = useState<(typeof SHAPES)[number]>("brush");
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>(2);
  const [said, say] = useState("");
  const [draft, showDraft] = useState<Draft | null>(null);
  // The events of a fast pointer come before React has the last one.
  const current = useRef<Draft | null>(null);
  const setDraft = (next: Draft | null) => {
    current.current = next;
    showDraft(next);
  };
  /** Of the pointer, or the square of the keyboard. */
  const [cursor, setCursor] = useState<{ at: Point; isSquare: boolean } | null>(null);
  /** The first corner of a rectangle made with the keyboard. */
  const [corner, setCorner] = useState<Point | null>(null);
  const { exploration, paintFog, clear, undo } = useFogPainting(scene, draft);

  const { image, grid } = scene;
  const radius = Math.min(
    Math.max(MIN_BRUSH_RADIUS, (width * grid.size) / 2),
    Math.max(image.width, image.height),
  );
  const whole = { x: 0, y: 0, width: image.width, height: image.height };
  const base = { type: "paint_fog", sceneId: scene.id, action } as const;
  const brush = (points: ReturnType<typeof roundPoint>[]): PaintFog => ({ ...base, shape: { type: "brush", points, radius } }); // prettier-ignore
  const rectangle = (from: Point, to: Point): PaintFog | null => {
    const onMap = ([x, y]: Point) =>
      roundPoint([Math.min(Math.max(x, 0), image.width), Math.min(Math.max(y, 0), image.height)]);
    const area = rectBetween(onMap(from), onMap(to));
    return area.width < 1 || area.height < 1 ? null : { ...base, shape: { type: "rectangle", area } }; // prettier-ignore
  };
  /** The corners around both squares. */
  const around = (a: Point, b: Point): [Point, Point] => {
    const half = grid.size / 2;
    return [
      [Math.min(a[0], b[0]) - half, Math.min(a[1], b[1]) - half],
      [Math.max(a[0], b[0]) + half, Math.max(a[1], b[1]) + half],
    ];
  };
  const send = async (command: PaintFog, text: string = t(`gm.vision.fog.done.${action}`)) => {
    if (await paintFog(command)) say(text);
  };

  useMapCursor("crosshair");
  useMapEvents({
    onPointerMove: (pointer) => {
      // The place chosen with the keyboard stays until the pointer comes back.
      if (pointer) setCursor({ at: pointer.position, isSquare: false });
      else if (!cursor?.isSquare) setCursor(null);
    },
    onDrag: ({ phase, start, position }) => {
      const scale = view?.camera.scale ?? 1;
      if (phase === "cancelled") {
        setDraft(null);
        return true;
      }
      setCorner(null);
      setCursor({ at: position, isSquare: false });
      if (shape === "rectangle") {
        const command = rectangle(start, position);
        const isLarge = Math.max(Math.abs(position[0] - start[0]), Math.abs(position[1] - start[1])) * scale >= MIN_SIDE; // prettier-ignore
        const isDrawn = command !== null && isLarge;
        setDraft(isDrawn && phase !== "end" ? { stroke: {}, command } : null);
        if (isDrawn && phase === "end") void send(command);
        return true;
      }
      const stroke = current.current;
      const at = roundPoint(position);
      if (phase === "start" || stroke?.command.shape.type !== "brush") {
        setDraft({ stroke: {}, command: brush([at]) });
        return true;
      }
      const { points } = stroke.command.shape;
      const last = points.at(-1) ?? at;
      const isNear = Math.hypot(at[0] - last[0], at[1] - last[1]) * scale < MIN_STEP;
      if (phase === "end") {
        setDraft(null);
        void send({ ...stroke.command, shape: { ...stroke.command.shape, points: isNear ? points : [...points, at] } }); // prettier-ignore
        return true;
      }
      if (isNear) return true;
      // One point is left for the end.
      if (points.length >= MAX_STROKE_POINTS - 1) {
        void send(stroke.command);
        setDraft({ stroke: {}, command: { ...stroke.command, shape: { ...stroke.command.shape, points: [last, at] } } }); // prettier-ignore
        return true;
      }
      const command = { ...stroke.command, shape: { ...stroke.command.shape, points: [...points, at] } }; // prettier-ignore
      setDraft({ stroke: stroke.stroke, command });
      return true;
    },
    onClick: ({ position }) => {
      if (position && shape === "brush") void send(brush([roundPoint(position)]));
    },
    onDoubleClick: () => undefined,
    onContextMenu: () => undefined,
  });

  const centerOf = (column: number, row: number): Point => [
    Math.min(Math.max(grid.offsetX + (column + 0.5) * grid.size, 0), image.width),
    Math.min(Math.max(grid.offsetY + (row + 0.5) * grid.size, 0), image.height),
  ];
  const step = (columns: number, rows: number) => {
    const visible = view?.visibleRect ?? whole;
    const middle: Point = [visible.x + visible.width / 2, visible.y + visible.height / 2];
    const from = squareAt(cursor?.at ?? middle, image, grid);
    // The first key only shows where it is.
    const isFirst = !cursor?.isSquare;
    const at = isFirst
      ? centerOf(from.column, from.row)
      : centerOf(from.column + columns, from.row + rows);
    const { column, row } = squareAt(at, image, grid);
    const inside = centerOf(column, row);
    setCursor({ at: inside, isSquare: true });
    if (view && !isInside(inside, visible)) view.centerOn(inside, { animate: true });
    say(t("gm.vision.fog.square", { column: column + 1, row: row + 1 }));
  };
  const act = () => {
    if (!cursor?.isSquare) return step(0, 0);
    if (shape === "brush") return void send(brush([roundPoint(cursor.at)]));
    if (!corner) {
      setCorner(cursor.at);
      return say(t("gm.vision.fog.corner"));
    }
    const command = rectangle(...around(corner, cursor.at));
    setCorner(null);
    if (command) void send(command);
  };
  const focusMap = () =>
    view?.canvas.closest(".scene-map")?.querySelector<HTMLElement>(".gm-map-focus")?.focus();
  /** The next Enter is for the map, and not for the button. */
  const choose = (change: () => void, name: string) => {
    change();
    setCorner(null);
    say(name);
    focusMap();
  };
  const chooseAction = (next: FogAction) =>
    choose(() => setAction(next), t(`gm.vision.fog.${next}`));
  const chooseShape = (next: typeof shape) =>
    choose(() => setShape(next), t(`gm.vision.fog.${next}`));
  const chooseWidth = (next: typeof width) =>
    choose(() => setWidth(next), t("gm.vision.fog.widthOf", { count: next }));
  const resize = (by: -1 | 1) => {
    const next = WIDTHS[WIDTHS.indexOf(width) + by];
    if (next) chooseWidth(next);
  };

  const { lastStep } = state;
  const isFogStep = lastStep !== undefined && FOG_STEPS.includes(lastStep.command);
  const undoLast = async () => {
    setCorner(null);
    const undone = await undo();
    if (!undone) return;
    const { command, elsewhere } = undone;
    if (!FOG_STEPS.includes(command)) say(t("gm.vision.fog.undoneOther"));
    else if (elsewhere === null) say(t("gm.vision.fog.undone"));
    else say(t("gm.vision.fog.undoneIn", { name: elsewhere }));
  };
  const clearWhole = async (type: "clear_fog" | "clear_exploration") => {
    const { ok, isStep } = await clear(type);
    if (ok) say(t(`gm.vision.fog.${type}.${isStep ? "done" : "nothing"}`));
  };
  const leave = () => setMode("select");

  useShortcuts([
    { keys: ["C"], name: t("gm.vision.fog.nextAction"), run: () => chooseAction(after(ACTIONS, action)) }, // prettier-ignore
    { keys: ["X"], name: t("gm.vision.fog.nextShape"), run: () => chooseShape(after(SHAPES, shape)) }, // prettier-ignore
    { keys: [","], name: t("gm.vision.fog.smaller"), run: () => resize(-1) },
    { keys: ["."], name: t("gm.vision.fog.larger"), run: () => resize(1) },
    { keys: ["ArrowLeft"], name: t("gm.keys.left"), run: () => step(-1, 0) },
    { keys: ["ArrowRight"], name: t("gm.keys.right"), run: () => step(1, 0) },
    { keys: ["ArrowUp"], name: t("gm.keys.up"), run: () => step(0, -1) },
    { keys: ["ArrowDown"], name: t("gm.keys.down"), run: () => step(0, 1) },
    { keys: ["Enter"], name: t("gm.vision.fog.enter"), run: act },
    {
      keys: ["Ctrl+Z"],
      name: t("gm.vision.fog.undoKey"),
      // A held key must not take back the whole fight.
      run: ({ repeat }) => void (repeat || undoLast()),
    },
    { keys: ["Escape"], name: t("gm.vision.fog.leave"), run: () => (corner ? setCorner(null) : leave()) }, // prettier-ignore
  ]);
  const shortcuts = useActiveShortcuts("tool");

  const shapes = useMemo((): MapShape[] => {
    if (!cursor) return [];
    if (shape === "brush") {
      const circle = { kind: "circle", center: cursor.at, radius } as const;
      return [
        { id: "edge", ...circle, stroke: EDGE },
        { id: "brush", ...circle, stroke: LINE },
      ];
    }
    if (!cursor.isSquare) return [];
    const half = grid.size / 2;
    const [x, y] = cursor.at;
    const from = corner ?? cursor.at;
    const rect = {
      x: Math.min(x, from[0]) - half,
      y: Math.min(y, from[1]) - half,
      width: Math.abs(x - from[0]) + grid.size,
      height: Math.abs(y - from[1]) + grid.size,
    };
    return [
      { id: "edge", kind: "rect", rect, stroke: EDGE },
      { id: "square", kind: "rect", rect, stroke: LINE },
    ];
  }, [cursor, shape, radius, corner, grid.size]);

  return (
    <>
      <FogDrawing exploration={exploration} isStrong />
      <MapOverlay shapes={shapes} layer="above" />
      <ToolPanel title={t("gm.vision.fog.title")} takesFocus={false}>
        <div className="fog-tool">
          <p className="fog-said" role="status">
            {said}
          </p>
          <div role="group" aria-label={t("gm.vision.fog.action")} className="fog-actions">
            {ACTIONS.map((id) => (
              <Button key={id} aria-pressed={id === action} onClick={() => chooseAction(id)}>
                <span className="fog-swatch" data-action={id} aria-hidden="true" />
                {t(`gm.vision.fog.${id}`)}
              </Button>
            ))}
          </div>
          <p className="gm-panel-help fog-help">{t(`gm.vision.fog.help.${action}`)}</p>
          <div role="group" aria-label={t("gm.vision.fog.shape")} className="fog-pair">
            {SHAPES.map((id) => (
              <Button key={id} aria-pressed={id === shape} onClick={() => chooseShape(id)}>
                {t(`gm.vision.fog.${id}`)}
              </Button>
            ))}
          </div>
          {shape === "brush" && (
            <div role="group" aria-labelledby="fog-width" className="fog-widths">
              <h3 id="fog-width">{t("gm.vision.fog.width")}</h3>
              {WIDTHS.map((value) => (
                <Button
                  key={value}
                  aria-label={t("gm.vision.fog.widthOf", { count: value })}
                  aria-pressed={value === width}
                  onClick={() => chooseWidth(value)}
                >
                  {value}
                </Button>
              ))}
            </div>
          )}
          <Button
            aria-keyshortcuts="Control+Z"
            isBlocked={lastStep === undefined}
            onClick={() => void undoLast()}
          >
            {t(lastStep && !isFogStep ? "gm.vision.fog.undoOther" : "gm.vision.fog.undo")}
          </Button>
          <div role="group" aria-labelledby="fog-whole" className="fog-pair">
            <h3 id="fog-whole">{t("gm.vision.fog.whole")}</h3>
            {(["cover", "reveal"] as const).map((id) => (
              <Button
                key={id}
                onClick={() =>
                  void send(
                    { ...base, action: id, shape: { type: "rectangle", area: whole } },
                    t(`gm.vision.fog.allDone.${id}`),
                  )
                }
              >
                {t(`gm.vision.fog.all.${id}`)}
              </Button>
            ))}
            <Button className="fog-wide" onClick={() => void clearWhole("clear_fog")}>
              {t("gm.vision.fog.clear_fog.name")}
            </Button>
            <Button className="fog-wide" onClick={() => void clearWhole("clear_exploration")}>
              {t("gm.vision.fog.clear_exploration.name")}
            </Button>
          </div>
          <p className="gm-panel-help">{t("gm.vision.fog.wholeHelp")}</p>
          <details>
            <summary>{t("gm.keys.title")}</summary>
            <ShortcutList shortcuts={shortcuts} />
          </details>
          <Button kind="primary" aria-keyshortcuts="V" onClick={leave}>
            {t("gm.vision.fog.leave")}
          </Button>
        </div>
      </ToolPanel>
    </>
  );
}
