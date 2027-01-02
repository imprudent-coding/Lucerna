import {
  countLegs,
  distance,
  snapToken,
  squareAt,
  type DiagonalRule,
  type Point,
} from "@lucerna/engine";
import type { Language, Scene } from "@lucerna/schema";
import { hasProvisionalGrid } from "@lucerna/table";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { Icon } from "../../../components/icons.tsx";
import { formatDistance } from "../../../i18n/format.ts";
import type { MapDragEvent, MapPointer, MapShape } from "../../../rendering/map-view.ts";
import type { GmTool } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { useMapCursor, useMapEvents } from "../../map-events.ts";
import { MapOverlay } from "../../MapOverlay.tsx";
import { isInside } from "../../selection.ts";
import { useShortcuts } from "../../shortcuts.ts";
import { placeLabel } from "./label-place.ts";
import "./measure.css";
import { readRule, saveRule } from "./rule.ts";

const LINE = { color: "#ffffff", width: 3 };
const EDGE = { color: "#15120f", width: 6.5 };
const NEXT = { ...LINE, dash: [8, 5] } as const;
const DOT = { fill: { color: "#ffffff" }, stroke: { color: "#15120f", width: 2 } };
const SQUARE = { color: "#ffffff", alpha: 0.25 };
const SQUARE_EDGE = { color: "#15120f", width: 1.5 };

/** A point of the path, as it is drawn, and the token there that covers several squares. */
interface Stop {
  readonly position: Point;
  readonly token?: { readonly center: Point; readonly width: number };
}
interface Path {
  readonly points: readonly Stop[];
  /**
   * `open`: the next leg follows the pointer. `dragged`: it stays as it is, and a click adds a leg.
   * `done`: a click starts another one.
   */
  readonly state: "open" | "dragged" | "done";
}
const EMPTY: Path = { points: [], state: "open" };

/** Where the next point would go, before it is put in the middle of a square. */
interface Aim {
  readonly position: Point;
  readonly isKey: boolean;
}

function Measure() {
  const { t } = useTranslation();
  const { scene, setMode } = useGm();
  const isReady = scene !== undefined && !hasProvisionalGrid(scene);
  if (isReady) return <Ruler scene={scene} />;
  return (
    <>
      <IgnoreMap />
      <div className="map-task">
        <p role="status">{t("gm.measure.noGrid")}</p>
        <Button onClick={() => setMode("scale")}>{t("gm.scale.title")}</Button>
      </div>
    </>
  );
}

/** Without a grid there is nothing to measure, but the tokens stay where they are. */
function IgnoreMap() {
  const { setMode } = useGm();
  const { t } = useTranslation();
  const ignore = () => undefined;
  useMapEvents({ onClick: ignore, onDoubleClick: ignore, onContextMenu: ignore });
  useShortcuts([{ keys: ["Escape"], name: t("common.cancel"), run: () => setMode("select") }]);
  return null;
}

function Ruler({ scene }: { scene: Scene }) {
  const { t, i18n } = useTranslation();
  const { state, tokens, view, setMode } = useGm();
  const { image, grid } = scene;
  const { distanceUnit } = state.campaign;
  const [rule, setRule] = useState(readRule);
  const [path, setPath] = useState(EMPTY);
  const [aim, setAim] = useState<Aim | null>(null);
  const [said, say] = useState("");
  const [, setCameraChanges] = useState(0);
  // Several events can come before the next rendering.
  const current = useRef(EMPTY);
  /** What to go back to if the drag in progress is cancelled. */
  const before = useRef<Path | null>(null);
  /** In pixels of the window. */
  const pointer = useRef<{ at: Point; isTouch: boolean } | null>(null);
  const label = useRef<HTMLParagraphElement>(null);

  const change = (next: Path) => {
    current.current = next;
    setPath(next);
  };
  const middleOf = (position: Point) => snapToken(position, 1, image, grid);
  const tokenAt = (position: Point) =>
    tokens.findLast(
      (other) => distance(other.position, position) <= (other.size * grid.size) / 2,
    ) ??
    // A large one has the squares in its corners too.
    tokens.findLast(({ size, position: [x, y] }) => {
      const half = size > 1 ? (size * grid.size) / 2 : 0;
      return Math.abs(x - position[0]) < half && Math.abs(y - position[1]) < half;
    });
  const widthOf = (position: Point): Pick<Stop, "token"> => {
    const token = tokenAt(position);
    return token && token.size > 1 ? { token: { center: token.position, width: token.size } } : {};
  };
  /** The middle of the token there, unless it is smaller than its square, or of the square. */
  const startAt = (position: Point): Stop => {
    const token = tokenAt(position);
    const isWhole = token !== undefined && token.size >= 1;
    return {
      position: isWhole ? token.position : middleOf(token?.position ?? position),
      ...widthOf(position),
    };
  };
  /** The square there, which can be of a large token. */
  const stopAt = (position: Point): Stop => {
    const middle = middleOf(position);
    return { position: middle, ...widthOf(middle) };
  };
  const describe = (squares: number) =>
    t("gm.measure.length", {
      count: squares,
      distance: formatDistance(squares, i18n.language as Language, distanceUnit),
    });
  const resultOf = (stops: readonly Stop[], counted: DiagonalRule): string[] => {
    const [first, end] = [stops[0], stops.at(-1)];
    // Between them the path goes through the squares that were chosen.
    const centers = stops.map((stop) =>
      stop === first || stop === end ? (stop.token?.center ?? stop.position) : stop.position,
    );
    const legs = countLegs(centers, grid.size, counted, {
      first: first?.token?.width ?? 1,
      last: end?.token?.width ?? 1,
    });
    const last = legs.at(-1);
    if (last === undefined) return [];
    if (legs.length === 1) return [describe(last)];
    return [
      t("gm.measure.last", { length: describe(last) }),
      t("gm.measure.total", { length: describe(legs.reduce((sum, leg) => sum + leg, 0)) }),
    ];
  };

  const isSame = (a: Point, b: Point) => distance(a, b) < grid.size * 1e-3;
  const isOnStart = ({ points }: Path, position: Point) =>
    points.length === 1 &&
    points[0] !== undefined &&
    isSame(startAt(position).position, points[0].position);
  const begin = (position: Point): Path => ({ points: [startAt(position)], state: "open" });
  const press = (position: Point, next: Path["state"] = "open") => {
    const last = current.current;
    const end = last.points.at(-1);
    if (!end || last.state === "done") {
      const started = begin(position);
      change(started);
      const { column, row } = squareAt(started.points[0]?.position ?? position, image, grid);
      say(t("gm.measure.started", { column: column + 1, row: row + 1 }));
      return;
    }
    // A second click on the start, as in a double click, is nothing.
    if (isOnStart(last, position)) return;
    const target = stopAt(position);
    if (isSame(target.position, end.position)) {
      change({ ...last, state: "done" });
      return;
    }
    const points = [...last.points, target];
    change({ points, state: next });
    say(resultOf(points, rule).join(". "));
  };
  const clear = () => {
    change(EMPTY);
    say(t("gm.measure.cleared"));
  };

  const followPointer = ({ position, pointerType }: MapPointer) => {
    const at = view?.toClient(position);
    pointer.current = at ? { at, isTouch: pointerType === "touch" } : null;
  };
  const followDrag = (event: MapDragEvent) => {
    const { phase, position, start, pointerType } = event;
    followPointer(event);
    if (phase === "start") {
      const last = current.current;
      before.current = last;
      // A hand that moves during a click must not lose the legs already there.
      if (last.points.length === 0 || last.state !== "open") change(begin(start));
    }
    setAim({ position, isKey: false });
    if (phase !== "end" && phase !== "cancelled") return;
    const last = before.current ?? EMPTY;
    before.current = null;
    if (phase === "cancelled") change(last);
    else press(position, last.points.length > 0 && last.state === "open" ? "open" : "dragged");
    if (pointerType === "touch") {
      pointer.current = null;
      setAim(null);
    }
  };

  useMapCursor("crosshair");
  useMapEvents({
    onPointerMove: (moved) => {
      if (!moved) {
        pointer.current = null;
        setAim((last) => (last?.isKey ? last : null));
        return;
      }
      const last = pointer.current;
      followPointer(moved);
      const at = pointer.current?.at;
      // Only the map moved, under a pointer left there while the keys are used.
      const isStill = last !== null && at !== undefined && distance(last.at, at) < 1;
      setAim((aimed) =>
        aimed?.isKey && isStill ? aimed : { position: moved.position, isKey: false },
      );
    },
    onClick: ({ position, source }) => {
      if (!position) return;
      const isTouch = "pointerType" in source && source.pointerType === "touch";
      setAim(isTouch ? null : { position, isKey: false });
      press(position);
    },
    // Otherwise they would be for the token there.
    onDoubleClick: () => undefined,
    onContextMenu: () => undefined,
    onDrag: followDrag,
    onCameraChange: () => setCameraChanges((count) => count + 1),
  });

  /** Where the keys start from. */
  const cursor = (): Point => {
    const last = path.points.at(-1)?.position;
    if (aim) return aim.position;
    if (last) return last;
    const { x, y, width, height } = view?.visibleRect ?? { x: 0, y: 0, ...image };
    return [x + width / 2, y + height / 2];
  };
  const moveTo = (position: Point) => {
    setAim({ position, isKey: true });
    if (view && !isInside(position, view.visibleRect)) view.centerOn(position);
  };
  const go = (columns: number, rows: number) => {
    if (before.current) return;
    const [x, y] = middleOf(cursor());
    if (current.current.state === "dragged") change({ ...current.current, state: "open" });
    moveTo(middleOf([x + columns * grid.size, y + rows * grid.size]));
  };
  useShortcuts([
    { keys: ["ArrowLeft"], name: t("gm.keys.left"), run: () => go(-1, 0) },
    { keys: ["ArrowRight"], name: t("gm.keys.right"), run: () => go(1, 0) },
    { keys: ["ArrowUp"], name: t("gm.keys.up"), run: () => go(0, -1) },
    { keys: ["ArrowDown"], name: t("gm.keys.down"), run: () => go(0, 1) },
    {
      keys: ["Enter"],
      name: t("gm.measure.enter"),
      run: () => {
        if (before.current) return;
        const position = cursor();
        press(position);
        moveTo(middleOf(position));
      },
    },
    {
      keys: ["Escape"],
      name: t("gm.measure.escape"),
      // During a drag the map takes this key.
      run: () => (current.current.points.length > 0 ? clear() : setMode("select")),
    },
  ]);

  const { points } = path;
  const last = points.at(-1);
  const isFollowed = path.state === "open" && last !== undefined && aim !== null;
  const end = isFollowed && !isOnStart(path, aim.position) ? stopAt(aim.position) : null;
  // After a click the pointer is still on the last point: that leg is the one to read.
  const next = end && last && !isSame(end.position, last.position) ? end : null;
  const shown = next ? [...points, next] : points;
  const lines = resultOf(shown, rule);
  const target = shown.at(-1)?.position;

  useLayoutEffect(() => {
    const element = label.current;
    if (!element || !view || !target) return;
    const { left, top, width, height } = view.canvas.getBoundingClientRect();
    const inMap = ([x, y]: Point): Point => [x - left, y - top];
    const [x, y] = placeLabel(
      inMap(view.toClient(target)),
      { width: element.offsetWidth, height: element.offsetHeight },
      { width, height },
      pointer.current && { ...pointer.current, at: inMap(pointer.current.at) },
    );
    element.style.transform = `translate(${x}px, ${y}px)`;
  });

  const drawn = useMemo(
    (): MapShape[] => [
      ...(points.length > 1
        ? [EDGE, LINE].map((stroke, index): MapShape => ({
            id: `line${index}`,
            kind: "line",
            points: points.map(({ position }) => position),
            stroke,
          }))
        : []),
      ...points.map(({ position }, index): MapShape => ({
        id: `point${index}`,
        kind: "point",
        position,
        radius: 5,
        ...DOT,
      })),
    ],
    [points],
  );
  const aimed: MapShape[] = [];
  if (aim) {
    const [x, y] = middleOf(aim.position);
    const side = grid.size;
    const rect = { x: x - side / 2, y: y - side / 2, width: side, height: side };
    aimed.push({ id: "square", kind: "rect", rect, fill: SQUARE, stroke: SQUARE_EDGE });
    if (!last || path.state === "done") {
      aimed.push({
        id: "start",
        kind: "point",
        position: startAt(aim.position).position,
        radius: 5,
        ...DOT,
      });
    }
  }
  if (next && last) {
    const ends = [last.position, next.position];
    aimed.push(
      { id: "next-edge", kind: "line", points: ends, stroke: EDGE },
      { id: "next", kind: "line", points: ends, stroke: NEXT },
    );
  }

  const other = rule === "same" ? "alternating" : "same";
  return (
    <>
      <MapOverlay shapes={drawn} layer="above" />
      <MapOverlay shapes={aimed} layer="above" />
      <div className="map-task measure-task">
        <div>
          <p role="status">{t(`gm.measure.rule.${rule}`)}</p>
          <p className="measure-note">{t("gm.measure.help")}</p>
        </div>
        {/* A click leaves the focus on the map, where Enter adds a leg. */}
        <Button
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setRule(other);
            saveRule(other);
          }}
        >
          {t(`gm.measure.use.${other}`)}
        </Button>
        <Button
          isBlocked={points.length === 0}
          onMouseDown={(event) => event.preventDefault()}
          onClick={clear}
        >
          {t("gm.measure.clear")}
        </Button>
      </div>
      <p className="visually-hidden" role="status">
        {said}
      </p>
      {lines.length > 0 && (
        // Said by the line above, and only when a leg is added.
        <p ref={label} className="measure-label" aria-hidden="true">
          {lines.map((line, index) => (
            <span key={index}>{line}</span>
          ))}
        </p>
      )}
    </>
  );
}

export default {
  id: "measure",
  kind: "mode",
  order: 25,
  name: (t) => t("gm.measure.title"),
  keys: ["R"],
  icon: (
    <Icon>
      <path d="M3 15.5L15.5 3 21 8.5 8.5 21zM6.5 12l2 2M9.5 9l3 3M12.5 6l2 2" />
    </Icon>
  ),
  usesArrows: true,
  takesFocus: true,
  mapHelp: (t) => t("gm.measure.mapHelp"),
  Active: Measure,
} satisfies GmTool;
