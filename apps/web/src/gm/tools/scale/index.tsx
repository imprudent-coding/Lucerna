import { countSquares, gridFromName, suggestGrid, type Point, type SuggestedGrid } from "@lucerna/engine"; // prettier-ignore
import type { Grid, ImageSize, Scene } from "@lucerna/schema";
import { hasProvisionalGrid } from "@lucerna/table";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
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
  largestSquare,
  MIN_SQUARE,
  moveCorner,
  normalizeGrid,
  pointsOf,
  sizeBetween,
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

/** Enough for a map of squares that can be used. */
const maxCount = (length: number) =>
  Math.min(MAX_COUNT, Math.max(1, Math.floor(length / MIN_SQUARE)));
const isInRange = (value: number | null, max: number): value is number =>
  value !== null && value >= 1 && value <= max;

function ScaleStep({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const gm = useGm();
  const { state, view, send, setMode, hideGrid, imageSource } = gm;
  const notify = useNotify();
  const { image } = scene;

  const fileName = gm.fileNameOf(scene);
  const isUnknown = hasProvisionalGrid(scene);
  const isNew = fileName !== undefined || isUnknown;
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

  const [maxColumns, maxRows] = [maxCount(image.width), maxCount(image.height)];
  const isCount = (value: number | null, max: number): value is number =>
    isInRange(value, max) && Number.isInteger(value);

  // The area.
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [columns, setColumns] = useState<number | null>(Math.min(3, maxColumns));
  const [rows, setRows] = useState<number | null>(Math.min(3, maxRows));
  const area = useMemo(
    () =>
      drawn && isCount(columns, maxColumns) && isCount(rows, maxRows)
        ? areaBetween(drawn, { columns, rows })
        : null,
    [drawn, columns, rows, maxColumns, maxRows],
  );
  const [isExtended, setIsExtended] = useState(false);
  const showArea = (points: Drawn, counts = { columns, rows }) => {
    setDrawn(points);
    const { columns: across, rows: down } = counts;
    if (isCount(across, maxColumns) && isCount(down, maxRows)) {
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
    if (!isInRange(value, maxColumns)) return;
    const [offsetX, offsetY] = anchor ?? [0, 0];
    change({ size: image.width / value, offsetX, offsetY });
  };

  const isTouched = useRef(false);
  /** The search found a grid after the user had corrected this one. */
  const [isKept, setIsKept] = useState(false);
  const showSuggestion = (found: SuggestedGrid) => {
    setIsKept(false);
    change(found.grid);
  };
  const chooseWay = (next: Method) => {
    chooseMethod(next);
    // Back from the far corner.
    if (isExtended) view?.fit({ animate: true });
    setIsExtended(false);
    if (next === "suggested") {
      isTouched.current = false;
      if (suggestion === "none") setSuggestion(null);
      else if (suggestion) showSuggestion(suggestion);
    }
    if (next === "area" && drawn) showArea(drawn);
    if (next === "distance") showLine(line);
    if (next === "width")
      showWidth(width ?? Math.min(maxColumns, countSquares(image, grid).columns));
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
      else if (isTouched.current) setIsKept(true);
      else {
        setGrid(normalizeGrid(suggested.grid, image));
        setIsKnown(true);
      }
    });
    return () => controller.abort();
  }, [isSearching, source, named, image]);

  useEffect(() => {
    hideGrid(true);
    return () => hideGrid(false);
  }, [hideGrid]);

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
    if (!isCount(columns, maxColumns) || !isCount(rows, maxRows)) return;
    const place = view?.visibleRect ?? { x: 0, y: 0, ...image };
    showArea(pointsOf(areaInside(place, normalizeGrid(grid, image), { columns, rows })));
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

  /**
   * What is on the map follows a fine adjustment, so that the next drag starts from there. A new size
   * leaves in its place the first corner of the rectangle, which is on the drawing.
   */
  const adjust = (next: Grid) => {
    isTouched.current = true;
    if (method === "area" && area) {
      const moved = { ...area, size: next.size, x: area.x + next.offsetX - grid.offsetX, y: area.y + next.offsetY - grid.offsetY }; // prettier-ignore
      setDrawn(pointsOf(moved));
      change(gridOfArea(moved));
      return;
    }
    if (method === "distance" && line) {
      const [[ax, ay], [bx, by]] = line;
      const ratio = next.size / grid.size;
      setLine([line[0], [ax + (bx - ax) * ratio, ay + (by - ay) * ratio]]);
    }
    setAnchor([next.offsetX, next.offsetY]);
    change(next);
  };

  /** What was written in a correction and cannot be used. Any other change of the grid replaces it. */
  const [wrong, setWrong] = useState<{ field: string; grid: Grid } | null>(null);
  const wrongField = wrong?.grid === grid ? wrong.field : null;
  const largest = largestSquare(image);
  const sizeError = t("gm.scale.sizeError", { min: MIN_SQUARE, max: largest });
  const isSize = (size: number) => size >= MIN_SQUARE && size <= largest;
  const errorOfCount = (value: number | null, max: number) =>
    isCount(value, max) ? undefined : t("gm.scale.wholeError", { max });
  const columnsError = errorOfCount(columns, maxColumns);
  const rowsError = errorOfCount(rows, maxRows);
  const widthError = isInRange(width, maxColumns)
    ? undefined
    : t("gm.scale.numberError", { max: maxColumns });
  const areaError = drawn && area && !isSize(sizeBetween(drawn, area)) ? sizeError : undefined;
  const distanceError = () => {
    if (distance === null || distance <= 0) return t("gm.scale.distanceError");
    if (!line) return undefined;
    const squares = unit === "squares" ? distance : distance / distancePerSquare(distanceUnit);
    const size = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]) / squares;
    return isSize(size) ? undefined : sizeError;
  };
  const problem = {
    suggested: undefined,
    area: columnsError ?? rowsError ?? areaError,
    distance: distanceError(),
    width: widthError,
  }[method];
  /** Otherwise the grid would be the one of before, and not what is written. */
  const canApply = isKnown && problem === undefined && wrongField === null;

  const [isBusy, run] = useBusy();
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);
  const leave = () => {
    // If the saving fails, the correction is still here.
    if (isBusy) return;
    if (isUnknown) notify.info(t("gm.scale.notSaved"), "grid");
    setMode("select");
  };
  const squares = countSquares(image, grid);
  const apply = () => {
    if (!canApply) return;
    run(async () => {
      const answer = await send({ type: "set_grid", sceneId: scene.id, grid });
      if (!answer.ok) return;
      notify.info(t("gm.scale.applied", squares), "grid");
      gm.confirmGrid(scene.id);
      // The user can have gone to another tool in the meantime.
      if (isOpen.current) setMode("select");
    });
  };
  useShortcuts([
    { keys: ["Enter"], name: t("gm.scale.apply"), run: apply },
    { keys: ["Escape"], name: t("gm.scale.leave"), run: leave },
  ]);

  /** The shortcuts leave the keys to the fields. */
  const pressInField = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (!(event.target instanceof HTMLInputElement)) return;
    if (event.key === "Enter") apply();
    else if (event.key === "Escape") leave();
    else return;
    event.preventDefault();
  };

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
      if (isKept) return t("gm.scale.kept");
      const isFromDrawing = suggestion && suggestion !== "none" && suggestion.source === "drawing";
      if (named && isFromDrawing) return t("gm.scale.notName");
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
      const values =
        columnsError || rowsError
          ? { columns: Math.min(3, maxColumns), rows: Math.min(3, maxRows) }
          : { columns, rows };
      return suggestion === "none"
        ? t("gm.scale.notFound", values)
        : t("gm.scale.drawArea", values);
    }
    if (method === "distance") return t(line ? "gm.scale.writeDistance" : "gm.scale.drawLine");
    return t("gm.scale.writeWidth");
  };

  return (
    <>
      {isShown && isKnown && problem === undefined && <GridLines grid={grid} image={image} />}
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
        <div className="scale" onKeyDown={pressInField}>
          <p className="scale-sentence" role="status">
            {sentence()}
          </p>

          {method === "suggested" && isKept && suggestion && suggestion !== "none" && (
            <Button onClick={() => showSuggestion(suggestion)}>{t("gm.scale.useFound")}</Button>
          )}
          {method === "area" && (
            <>
              <div className="scale-pair">
                <CountField
                  label={t("gm.scale.columns")}
                  value={columns}
                  max={maxColumns}
                  error={columnsError}
                  onChange={(value) => {
                    setColumns(value);
                    if (drawn) showArea(drawn, { columns: value, rows });
                  }}
                />
                <CountField
                  label={t("gm.scale.rows")}
                  value={rows}
                  max={maxRows}
                  error={rowsError}
                  onChange={(value) => {
                    setRows(value);
                    if (drawn) showArea(drawn, { columns, rows: value });
                  }}
                />
              </div>
              {areaError && (
                <p className="field-error" role="alert">
                  {areaError}
                </p>
              )}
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
                  error={distanceError()}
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
            <CountField
              label={t("gm.scale.width")}
              value={width}
              max={maxColumns}
              error={widthError}
              onChange={showWidth}
            />
          )}

          {canApply && (
            <p className="scale-result">{t("gm.scale.result", { ...squares, size: grid.size })}</p>
          )}
          <div className="actions">
            <Button kind="primary" isBusy={isBusy} isBlocked={!canApply} onClick={apply}>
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
              isValid={isSize}
              error={wrongField === "size" ? sizeError : undefined}
              onWrong={() => setWrong({ field: "size", grid })}
              step={SIZE_STEP}
              onChange={(size) => adjust({ ...grid, size })}
            />
            <StepField
              label={t("gm.scale.offsetX")}
              value={grid.offsetX}
              error={wrongField === "offsetX" ? t("gm.scale.offsetError") : undefined}
              onWrong={() => setWrong({ field: "offsetX", grid })}
              step={OFFSET_STEP}
              onChange={(offsetX) => adjust({ ...grid, offsetX })}
            />
            <StepField
              label={t("gm.scale.offsetY")}
              value={grid.offsetY}
              error={wrongField === "offsetY" ? t("gm.scale.offsetError") : undefined}
              onWrong={() => setWrong({ field: "offsetY", grid })}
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

const CountField = (props: {
  label: string;
  value: number | null;
  max: number;
  error: string | undefined;
  onChange: (value: number | null) => void;
}) => <NumberField {...props} min={1} />;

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
  usesArrows: true,
  hasPanel: true,
  Active: Scale,
} satisfies GmTool;
