import { countSquares, gridFromName, suggestGrid, type Point, type SuggestedGrid } from "@lucerna/engine"; // prettier-ignore
import type { Grid, ImageSize, Scene } from "@lucerna/schema";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { NumberField, Select } from "../../../components/fields.tsx";
import { Icon } from "../../../components/icons.tsx";
import { useNotify } from "../../../components/notifications.tsx";
import { useBusy } from "../../../components/use-busy.ts";
import { distancePerSquare } from "../../../i18n/format.ts";
import type { MapDragEvent, MapShape } from "../../../rendering/map-view.ts";
import type { GmTool } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { useMapCursor, useMapEvents } from "../../map-events.ts";
import { MapOverlay } from "../../MapOverlay.tsx";
import { useShortcuts } from "../../shortcuts.ts";
import { ToolPanel } from "../../ToolPanel.tsx";
import {
  areaBetween,
  areaInside,
  cornerOf,
  CORNERS,
  extendArea,
  gridOfArea,
  moveCorner,
  normalizeGrid,
  pointsOf,
  type Corner,
  type Drawn,
} from "./area.ts";
import { GridLines } from "./GridLines.tsx";
import { findHandle, Handle } from "./Handle.tsx";
import "./scale.css";
import { searchGrid } from "./search.ts";
import { StepField } from "./StepField.tsx";

const METHODS = ["suggested", "area", "distance", "width"] as const;
type Method = (typeof METHODS)[number];

/** A shorter drag was only an uncertain click, in pixels of the page. */
const MIN_DRAG = 6;
const SIZE_STEP = 0.05;
const OFFSET_STEP = 0.5;
/** Squares on each side of a corner when the view goes there. */
const AROUND = 3;
const USUAL_DISTANCE = 5;
const MAX_COUNT = 1_000;
const SHAPE = { stroke: { color: "#ffffff", width: 2.5 }, fill: { color: "#ff8a1f", alpha: 0.18 } };

/** Gives a scene its grid. It changes nothing until it is confirmed, with one command. */
function Scale() {
  const { scene } = useGm();
  return scene && <ScaleStep scene={scene} />;
}

const isCount = (value: number | null): value is number =>
  value !== null && value > 0 && value <= MAX_COUNT;

function ScaleStep({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const gm = useGm();
  const { state, view, send, setMode, hideGrid, select, imageSource } = gm;
  const notify = useNotify();
  const { image } = scene;

  const fileName = gm.fileNameOf(scene.id);
  const isNew = fileName !== undefined;
  const named = useMemo(() => gridFromName(fileName ?? "", image), [fileName, image]);

  const [method, chooseMethod] = useState<Method>(isNew ? "suggested" : "area");
  const [grid, setGrid] = useState<Grid>(named?.grid ?? scene.grid);
  const [suggestion, setSuggestion] = useState<SuggestedGrid | "none" | null>(null);
  const [isShown, setIsShown] = useState(true);
  /** Not while the grid is only the one that a new scene must have. */
  const [isKnown, setIsKnown] = useState(!isNew || named !== null);
  const change = (next: Grid) => {
    setGrid(normalizeGrid(next, image));
    setIsKnown(true);
  };

  // The area.
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [columns, setColumns] = useState<number | null>(3);
  const [rows, setRows] = useState<number | null>(3);
  const area = useMemo(
    () =>
      drawn && isCount(columns) && isCount(rows) ? areaBetween(drawn, { columns, rows }) : null,
    [drawn, columns, rows],
  );
  const [isExtended, setIsExtended] = useState(false);
  const showArea = (points: Drawn, counts = { columns, rows }) => {
    setDrawn(points);
    const { columns: across, rows: down } = counts;
    if (isCount(across) && isCount(down)) {
      change(gridOfArea(areaBetween(points, { columns: across, rows: down })));
    }
  };

  // The distance.
  const { distanceUnit } = state.campaign;
  const [line, setLine] = useState<Drawn | null>(null);
  const [distance, setDistance] = useState<number | null>(USUAL_DISTANCE);
  const [unit, setUnit] = useState<"squares" | "campaign">("squares");
  /** Where the user put the corner of a square. */
  const [anchor, setAnchor] = useState<Point | null>(null);
  const showLine = (points: Drawn | null, value = distance, chosen = unit) => {
    setLine(points);
    if (!points || value === null || value <= 0) return;
    const squares = chosen === "squares" ? value : value / distancePerSquare(distanceUnit);
    const [[ax, ay], [bx, by]] = points;
    const [offsetX, offsetY] = anchor ?? [ax, ay];
    change({ size: Math.hypot(bx - ax, by - ay) / squares, offsetX, offsetY });
  };

  // The squares across the whole map.
  const [width, setWidth] = useState<number | null>(null);
  const showWidth = (value: number | null) => {
    setWidth(value);
    if (!isCount(value)) return;
    const [offsetX, offsetY] = anchor ?? [0, 0];
    change({ size: image.width / value, offsetX, offsetY });
  };

  const isTouched = useRef(false);
  const chooseWay = (next: Method) => {
    chooseMethod(next);
    // Back from the far corner.
    if (isExtended) view?.fit({ animate: true });
    setIsExtended(false);
    if (next === "suggested" && suggestion && suggestion !== "none") change(suggestion.grid);
    if (next === "area" && drawn) showArea(drawn);
    if (next === "distance") showLine(line);
    if (next === "width") showWidth(width ?? countSquares(image, grid).columns);
  };

  const isSearching = method === "suggested" && suggestion === null;
  const source = imageSource(image.fileId);
  useEffect(() => {
    if (!isSearching || source === undefined) return;
    const controller = new AbortController();
    void searchGrid(source, controller.signal).then((found) => {
      if (controller.signal.aborted) return;
      const suggested = suggestGrid(named, found);
      setSuggestion(suggested ?? "none");
      if (!suggested) chooseMethod("area");
      else if (!isTouched.current) {
        setGrid(normalizeGrid(suggested.grid, image));
        setIsKnown(true);
      }
    });
    return () => controller.abort();
  }, [isSearching, source, named, image]);

  useEffect(() => {
    // Otherwise the arrow keys would move it.
    select(null);
    hideGrid(true);
    return () => hideGrid(false);
  }, [select, hideGrid]);

  const points = pointsToMove();
  function pointsToMove(): readonly Point[] {
    if (method === "area" && area) return CORNERS.map((corner) => cornerOf(area, corner));
    if (method === "distance" && line) return line;
    return [];
  }
  const movePoint = (index: number, to: Point) => {
    if (method === "area" && area) showArea(moveCorner(area, index as Corner, to));
    else if (line) showLine(index === 0 ? [to, line[1]] : [line[0], to]);
  };

  const drag = useRef<{ index: number; area: typeof area; before: Drawn | null }>(null);
  const followDrag = ({ phase, start, position, pointerType }: MapDragEvent) => {
    if (method !== "area" && method !== "distance") return false;
    const scale = view?.camera.scale ?? 1;
    const show = method === "area" ? showArea : showLine;
    if (phase === "start") {
      const index = findHandle(points, start, scale, pointerType);
      drag.current = { index, area, before: method === "area" ? drawn : line };
      return true;
    }
    const { current } = drag;
    if (!current) return true;
    if (phase === "cancelled") {
      if (current.before) show(current.before);
      else if (method === "area") setDrawn(null);
      else setLine(null);
      return true;
    }
    const to = clampTo(image, position);
    const { index, before } = current;
    if (index < 0) {
      if (Math.hypot(to[0] - start[0], to[1] - start[1]) * scale >= MIN_DRAG) {
        setIsExtended(false);
        show([clampTo(image, start), to]);
      }
    } else if (current.area && method === "area") {
      showArea(moveCorner(current.area, index as Corner, to));
    } else if (before) {
      showLine(index === 0 ? [to, before[1]] : [before[0], to]);
    }
    return true;
  };
  useMapEvents({
    onDrag: followDrag,
    onClick: ({ position }) => {
      if (!position || (method !== "distance" && method !== "width")) return;
      setAnchor(position);
      change({ ...grid, offsetX: position[0], offsetY: position[1] });
    },
  });
  useMapCursor(method === "suggested" ? null : "crosshair");

  const placeArea = () => {
    if (!isCount(columns) || !isCount(rows)) return;
    const place = view?.visibleRect ?? { x: 0, y: 0, ...image };
    showArea(pointsOf(areaInside(place, grid, { columns, rows })));
  };
  const placeLine = () => {
    const { x, y, width: across, height } = view?.visibleRect ?? { x: 0, y: 0, ...image };
    const middle = y + height / 2;
    const half = Math.min(grid.size * USUAL_DISTANCE, across / 2) / 2;
    showLine([
      [x + across / 2 - half, middle],
      [x + across / 2 + half, middle],
    ]);
  };
  const extended = method === "area" && area ? extendArea(area, image) : null;
  const extend = () => {
    if (!extended) return;
    const { columns: across, rows: down, size } = extended.area;
    setColumns(across);
    setRows(down);
    showArea(pointsOf(extended.area), { columns: across, rows: down });
    setIsExtended(true);
    const [x, y] = cornerOf(extended.area, extended.corner);
    const side = size * AROUND;
    view?.showRect({ x: x - side, y: y - side, width: 2 * side, height: 2 * side }, { animate: true }); // prettier-ignore
  };

  /** What is on the map follows a fine adjustment, so that the next drag starts from there. */
  const adjust = (next: Grid) => {
    isTouched.current = true;
    change(next);
    if (method === "area" && area) {
      const moved = { ...area, size: next.size, x: area.x + next.offsetX - grid.offsetX, y: area.y + next.offsetY - grid.offsetY }; // prettier-ignore
      setDrawn(pointsOf(moved));
    } else {
      setAnchor([next.offsetX, next.offsetY]);
    }
  };

  const [isBusy, run] = useBusy();
  const leave = () => setMode("select");
  const squares = countSquares(image, grid);
  const apply = () => {
    if (!isKnown) return;
    run(async () => {
      const answer = await send({ type: "set_grid", sceneId: scene.id, grid });
      if (!answer.ok) return;
      notify.info(t("gm.scale.applied", squares));
      leave();
    });
  };
  useShortcuts([
    { keys: ["Enter"], name: t("gm.scale.apply"), run: apply },
    { keys: ["Escape"], name: t("gm.scale.leave"), run: leave },
  ]);

  const shapes = useMemo((): MapShape[] => {
    if (method === "area" && area) {
      const { x, y, size } = area;
      const rect = { x, y, width: size * area.columns, height: size * area.rows };
      return [{ id: "area", kind: "rect", rect, ...SHAPE }];
    }
    if (method !== "distance" || !line) return [];
    return [{ id: "line", kind: "line", points: line, stroke: SHAPE.stroke }];
  }, [method, area, line]);

  /** One thing to do at a time. */
  const sentence = () => {
    if (method === "suggested") {
      if (named) {
        return named.kind === "squares"
          ? t("gm.scale.fromName", { columns: named.columns, rows: named.rows })
          : t("gm.scale.fromPixels", { size: named.grid.size });
      }
      return t(isSearching ? "gm.scale.searching" : "gm.scale.fromDrawing");
    }
    if (method === "area") {
      if (isExtended) return t("gm.scale.moveFarCorner");
      if (area) return t("gm.scale.moveCorners");
      const values = { columns: columns ?? 3, rows: rows ?? 3 };
      return suggestion === "none"
        ? t("gm.scale.notFound", values)
        : t("gm.scale.drawArea", values);
    }
    if (method === "distance") return t(line ? "gm.scale.writeDistance" : "gm.scale.drawLine");
    return t("gm.scale.writeWidth");
  };

  return (
    <>
      {isShown && isKnown && <GridLines grid={grid} image={image} />}
      <MapOverlay shapes={shapes} layer="above" />
      {points.map((position, index) => (
        <Handle
          key={index}
          label={
            method === "area"
              ? t(`gm.scale.corners.${index as Corner}`)
              : t(`gm.scale.ends.${index as 0 | 1}`)
          }
          position={position}
          onMove={(to) => movePoint(index, clampTo(image, to))}
        />
      ))}
      <ToolPanel title={t("gm.scale.title")}>
        <div className="scale">
          <p className="scale-sentence" role="status">
            {sentence()}
          </p>

          {method === "area" && (
            <>
              <div className="scale-pair">
                <CountField
                  label={t("gm.scale.columns")}
                  value={columns}
                  onChange={(value) => {
                    setColumns(value);
                    if (drawn) showArea(drawn, { columns: value, rows });
                  }}
                />
                <CountField
                  label={t("gm.scale.rows")}
                  value={rows}
                  onChange={(value) => {
                    setRows(value);
                    if (drawn) showArea(drawn, { columns, rows: value });
                  }}
                />
              </div>
              {area ? (
                <Button isBlocked={!extended} onClick={extend}>
                  {t("gm.scale.extend")}
                </Button>
              ) : (
                <Button onClick={placeArea}>{t("gm.scale.placeArea")}</Button>
              )}
            </>
          )}
          {method === "distance" && (
            <>
              <div className="scale-pair">
                <NumberField
                  label={t("gm.scale.distance")}
                  value={distance}
                  min={0}
                  onChange={(value) => {
                    setDistance(value);
                    showLine(line, value);
                  }}
                />
                <Select
                  label={t("gm.scale.unit")}
                  value={unit}
                  options={[
                    { value: "squares", label: t("gm.scale.units.squares") },
                    { value: "campaign", label: t(`gm.scale.units.${distanceUnit}`) },
                  ]}
                  onChange={(value) => {
                    setUnit(value);
                    showLine(line, distance, value);
                  }}
                />
              </div>
              {!line && <Button onClick={placeLine}>{t("gm.scale.placeLine")}</Button>}
            </>
          )}
          {method === "width" && (
            <CountField label={t("gm.scale.width")} value={width} onChange={showWidth} />
          )}

          {isKnown && (
            <p className="scale-result">{t("gm.scale.result", { ...squares, size: grid.size })}</p>
          )}
          <div className="actions">
            <Button kind="primary" isBusy={isBusy} isBlocked={!isKnown} onClick={apply}>
              {t("gm.scale.apply")}
            </Button>
            <Button isBlocked={isBusy} onClick={leave}>
              {t("common.cancel")}
            </Button>
          </div>

          <fieldset className="scale-methods">
            <legend>{t("gm.scale.otherWays")}</legend>
            {METHODS.map((option) => (
              <label key={option}>
                <input
                  type="radio"
                  name="scale-method"
                  checked={option === method}
                  onChange={() => chooseWay(option)}
                />
                {t(`gm.scale.methods.${option}`)}
              </label>
            ))}
          </fieldset>

          <fieldset className="scale-fine">
            <legend>{t("gm.scale.fine")}</legend>
            <StepField
              label={t("gm.scale.size")}
              value={grid.size}
              step={SIZE_STEP}
              onChange={(size) => adjust({ ...grid, size })}
            />
            <StepField
              label={t("gm.scale.offsetX")}
              value={grid.offsetX}
              step={OFFSET_STEP}
              onChange={(offsetX) => adjust({ ...grid, offsetX })}
            />
            <StepField
              label={t("gm.scale.offsetY")}
              value={grid.offsetY}
              step={OFFSET_STEP}
              onChange={(offsetY) => adjust({ ...grid, offsetY })}
            />
            <label className="scale-show">
              <input
                type="checkbox"
                checked={isShown}
                onChange={(event) => setIsShown(event.target.checked)}
              />
              {t("gm.scale.show")}
            </label>
          </fieldset>
        </div>
      </ToolPanel>
    </>
  );
}

function CountField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <NumberField label={label} value={value} min={1} max={MAX_COUNT} step={1} onChange={onChange} />
  );
}

const clampTo = ({ width, height }: ImageSize, [x, y]: Point): Point => [
  Math.min(Math.max(x, 0), width),
  Math.min(Math.max(y, 0), height),
];

export default {
  id: "scale",
  kind: "mode",
  order: 30,
  name: (t) => t("gm.scale.title"),
  keys: ["G"],
  icon: (
    <Icon>
      <path d="M4 4h16v16H4zM9.33 4v16M14.67 4v16M4 9.33h16M4 14.67h16" />
    </Icon>
  ),
  hasPanel: true,
  Active: Scale,
} satisfies GmTool;
