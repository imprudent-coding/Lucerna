import type { Opening, Point, Scene } from "@lucerna/schema";
import {
  deleteElements,
  deleteSegment,
  joinWalls,
  moveCorner,
  moveElements,
  resizeOpening,
  slideOpening,
  splitWall,
  type Snapped,
} from "@lucerna/table";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../../components/buttons.tsx";
import { Icon } from "../../../../components/icons.tsx";
import { useNotify } from "../../../../components/notifications.tsx";
import type { MapDragEvent, MapShape } from "../../../../rendering/map-view.ts";
import { useGm } from "../../../gm-context.ts";
import { useMapCursor } from "../../../map-events.ts";
import { MapOverlay } from "../../../MapOverlay.tsx";
import { rectBetween } from "../../../selection.ts";
import { useShortcuts } from "../../../shortcuts.ts";
import { aim } from "../../aim.ts";
import { countElements, describeAim, describeElements, describeOpening, describePoint, describeWall } from "../../describe.ts"; // prettier-ignore
import { useEditor, useToolHistory } from "../../editor-context.ts";
import { endHandlesOf, handlesOf, selectedShapesOf, snapSign } from "../../elements.ts";
import { countAt, findElementAt, findSpot, idsInside, type FoundElement, type Spot } from "../../find.ts"; // prettier-ignore
import { newId } from "../../new-id.ts";
import { OpeningTypeButtons } from "../../OpeningTypeButtons.tsx";
import { centerOf, changeOpenings, OPENING_TYPES, snapAlong, toggleDoors, withState, withType, type OpeningType } from "../../openings.ts"; // prettier-ignore
import type { EditorTool } from "../../tools.ts";
import { useLive } from "../../use-live.ts";
import { usePointer, type Aimed, type Pointer } from "../../use-pointer.ts";

/** How near a wall or a corner is taken, in pixels of the page. */
const REACH = { mouse: 11, pen: 14, touch: 26, key: 11 };
const BOX = {
  stroke: { color: "#ffffff", width: 2, dash: [6, 4] },
  fill: { color: "#ffffff", alpha: 0.12 },
} as const;
const SEGMENT = { color: "#ffffff", width: 2.5, dash: [5, 5] } as const;
const HOVERED = { color: "#ffb020", width: 2.5 } as const;
const EDGE = { color: "#15120f", width: 5 } as const;

/** What moves, always from how the scene was at the start. */
type Grab = { readonly before: Scene; readonly start: Point } & (
  | { readonly kind: "corner"; readonly corner: Point }
  /** Walls and openings. An opening alone stays on its wall, and `corner` is its center. */
  | {
      readonly kind: "elements";
      readonly ids: ReadonlySet<string>;
      readonly corner: Point;
      readonly opening?: Opening | undefined;
    }
  | {
      readonly kind: "end";
      readonly opening: Opening;
      readonly end: "from" | "to";
      readonly corner: Point;
    }
);
interface Moving {
  readonly after: Scene;
  readonly target: Snapped;
}

const NOTHING: ReadonlySet<string> = new Set();

const idOf = (found: FoundElement): string =>
  "spot" in found ? found.spot.wallId : found.opening.id;
const pointsOf = (element: Scene["walls"][number] | Opening): readonly Point[] =>
  "points" in element ? element.points : [element.from, element.to];

function Select({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const { editing } = useGm();
  const { say, focusMap } = useEditor();
  const notify = useNotify();
  const [chosen, choose] = useState(NOTHING);
  /** Where a wall was last clicked: its segment can be deleted, and the wall divided there. */
  const [lastSpot, setSpot] = useState<Spot | null>(null);
  const [grab, setGrab, readGrab] = useLive<Grab | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [box, setBox, readBox] = useLive<{ start: Point; end: Point } | null>(null);
  const [isStretching, setIsStretching] = useState(true);

  // Another window can have deleted some of them.
  const ids = useMemo(
    () => new Set([...scene.walls, ...scene.openings].map(({ id }) => id).filter((id) => chosen.has(id))), // prettier-ignore
    [scene.walls, scene.openings, chosen],
  );
  const wallIds = useMemo(
    () => new Set(scene.walls.map(({ id }) => id).filter((id) => ids.has(id))),
    [scene.walls, ids],
  );
  const openings = scene.openings.filter(({ id }) => ids.has(id));
  const doors = openings.filter((opening) => opening.type === "door");
  const spotWall = lastSpot && scene.walls.find(({ id }) => id === lastSpot.wallId);
  const spot = spotWall && lastSpot.index < spotWall.points.length - 1 ? lastSpot : null;

  const find = ({ position, type }: Pointer) =>
    findElementAt(scene, position, REACH[type] / scale, ids);
  const select = (next: ReadonlySet<string>, at: Spot | null) => {
    choose(next);
    setSpot(at);
    say(describeElements(t, next, scene));
  };
  const pick = (found: FoundElement | null, isAdding: boolean) => {
    if (!found) {
      if (!isAdding) select(NOTHING, null);
      return;
    }
    const id = idOf(found);
    const at = "spot" in found ? found.spot : null;
    if (!isAdding) return select(new Set([id]), at);
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    select(next, next.has(id) ? at : null);
  };

  const take = (found: FoundElement, start: Point): Grab => {
    const before = scene;
    if (found.kind === "corner") return { kind: "corner", before, start, corner: found.point };
    if (found.kind === "end") {
      const { opening, end, point: corner } = found;
      return { kind: "end", before, start, opening, end, corner };
    }
    const id = idOf(found);
    const isChosen = ids.has(id);
    if (!isChosen) select(new Set([id]), "spot" in found ? found.spot : null);
    const moved = isChosen ? ids : new Set([id]);
    if (found.kind === "opening") {
      const [wall] = isChosen ? scene.walls.filter((other) => ids.has(other.id)) : [];
      const { opening } = found;
      // With a wall, its corner is what snaps.
      const corner = wall?.points[0] ?? centerOf(opening);
      return { kind: "elements", before, start, ids: moved, corner, opening: wall ? undefined : opening }; // prettier-ignore
    }
    const { index, point } = found.spot;
    const points = scene.walls.find((wall) => wall.id === id)?.points ?? [];
    const [a, b] = [points[index], points[index + 1]];
    const isFirstNearer = a && b && Math.hypot(a[0] - point[0], a[1] - point[1]) <= Math.hypot(b[0] - point[0], b[1] - point[1]); // prettier-ignore
    // The nearest corner is the one that snaps.
    const corner = (isFirstNearer ? a : b) ?? point;
    return { kind: "elements", before, start, ids: moved, corner };
  };
  /** An opening goes along its wall, and the others that are selected along theirs. */
  const moveAlong = (held: Grab, opening: Opening, wanted: Point, isSnapping: boolean): Moving => {
    const { before, corner } = held;
    const { id, from, to } = opening;
    const axis = Math.abs(to[0] - from[0]) > Math.abs(to[1] - from[1]) ? 0 : 1;
    const margin = held.kind === "end" ? 0 : Math.abs(to[axis] - from[axis]) / 2;
    const target = snapAlong(before, [from, to], wanted, { scale, isSnapping, before: margin });
    const after =
      held.kind === "end"
        ? resizeOpening(before, id, held.end, target)
        : held.kind === "elements" && held.ids.size > 1
          ? moveElements(before, held.ids, [target[0] - corner[0], target[1] - corner[1]], {
              stretch: isStretching,
            })
          : slideOpening(before, id, target);
    // Where it is, as another opening or the end of the wall can stop it.
    const moved = after.openings.find((other) => other.id === id) ?? opening;
    const point = held.kind === "end" ? moved[held.end] : centerOf(moved);
    return { after, target: { point, to: null } };
  };
  const moveTo = (held: Grab, pointer: Aimed): Moving => {
    const { before, start, corner } = held;
    const { position } = pointer;
    const wanted: Point = [corner[0] + position[0] - start[0], corner[1] + position[1] - start[1]];
    const opening = held.kind === "corner" ? undefined : held.opening;
    if (opening) return moveAlong(held, opening, wanted, pointer.isSnapping);
    const ids = held.kind === "elements" ? held.ids : NOTHING;
    const target = aim(before, wanted, {
      scale,
      isSnapping: pointer.isSnapping,
      isTouch: pointer.type === "touch",
      straightFrom: pointer.isStraight ? corner : undefined,
      ...(held.kind === "corner" ? { movingCorner: corner } : { movingWalls: ids }),
    });
    const to = target.point;
    const after =
      held.kind === "corner"
        ? moveCorner(before, corner, to)
        : moveElements(before, ids, [to[0] - corner[0], to[1] - corner[1]], {
            stretch: isStretching,
          });
    return { after, target };
  };
  const follow = (held: Grab, pointer: Aimed) => {
    const next = moveTo(held, pointer);
    setMoving(next);
    editing.preview(next.after);
    return next;
  };
  const release = () => {
    setGrab(null);
    setMoving(null);
    setBox(null);
    editing.preview(null);
  };
  const drop = (held: Grab, pointer: Aimed) => {
    const { after, target } = moveTo(held, pointer);
    release();
    if (editing.commit(held.before, after) !== "sent") return;
    setSpot(null);
    say(t("gm.editor.select.moved", { place: describePoint(t, target.point, scene) }));
  };

  const followDrag = (pointer: Aimed, { phase, start: pressed, shiftKey }: MapDragEvent) => {
    const start: Point = [...pressed];
    if (phase === "start") {
      const found = find({ ...pointer, position: start });
      if (found) setGrab(take(found, start));
      else setBox({ start, end: start });
      return;
    }
    if (phase === "cancelled") return release();
    const held = readGrab();
    if (held) return void (phase === "move" ? follow(held, pointer) : drop(held, pointer));
    const from = readBox()?.start;
    if (!from) return;
    if (phase === "move") return setBox({ start: from, end: [...pointer.position] });
    const inside = idsInside(scene, rectBetween(from, pointer.position));
    release();
    select(new Set([...(shiftKey ? ids : []), ...inside]), null);
  };

  /** What moves was taken from the scene as it is: it must not change until the end. */
  const isHolding = () => readGrab() !== null || readBox() !== null;
  const splitAt = (at: Spot | null) => {
    if (!at || isHolding()) return;
    const after = splitWall(scene, at.wallId, at.point, newId);
    const result = editing.commit(scene, after);
    if (result === "unchanged") notify.info(t("gm.editor.select.cannotSplit"), "editor");
    if (result !== "sent") return;
    setSpot(null);
    say(t("gm.editor.select.divided"));
  };
  /** On the line of the grid that crosses the wall there, if it is near. */
  const spotAt = (pointer: Aimed): Spot | null => {
    const near = findSpot(scene, pointer.position, REACH[pointer.type] / scale);
    if (!near) return null;
    const { point, to } = aim(scene, near.point, { scale, isSnapping: pointer.isSnapping });
    return (to === "wall" && findSpot(scene, point, 0.01)) || near;
  };

  const {
    pointer,
    scale,
    moveTo: moveCursor,
  } = usePointer(scene, {
    onPress: (pressed, hasShift) => {
      const held = readGrab();
      if (held) return drop(held, pressed);
      const found = find(pressed);
      const isAgain = found && ids.has(idOf(found)) && !hasShift;
      // From the keyboard there is no drag: Enter takes and Enter leaves.
      if (pressed.type === "key" && found && !hasShift && (found.kind === "corner" || isAgain)) {
        setGrab(take(found, [...pressed.position]));
        if (found.kind === "corner") {
          say(t("gm.editor.select.cornerTaken", { count: countAt(scene, found.point) }));
        } else if (found.kind === "end") say(t("gm.editor.select.endTaken"));
        else if (openings.length > 0) say(t("gm.editor.select.taken"));
        else say(t("gm.editor.select.wallsTaken", { count: ids.size }));
        return;
      }
      pick(found, hasShift);
    },
    enterName: t("gm.editor.select.enter"),
    onDoubleClick: (pressed) => {
      const found = find(pressed);
      if (found && "spot" in found) splitAt(spotAt(pressed));
    },
    onDrag: followDrag,
    onCursor: (cursor) => {
      const held = readGrab();
      if (held) return say(describeAim(t, follow(held, cursor).target, scene));
      const found = find(cursor);
      const place = describePoint(t, cursor.position, scene);
      if (!found) return say(place);
      if (found.kind === "corner") return say(`${place}. ${t("gm.editor.on.corner")}`);
      if (found.kind === "end") return say(`${place}. ${t("gm.editor.on.end")}`);
      if (found.kind === "opening") {
        return say(`${place}. ${describeOpening(t, found.opening, scene)}`);
      }
      const wall = scene.walls.find(({ id }) => id === found.spot.wallId);
      say(wall ? `${place}. ${describeWall(t, wall, scene)}` : place);
    },
  });

  const remove = () => {
    if (ids.size === 0 || isHolding()) return;
    if (editing.commit(scene, deleteElements(scene, ids), ids) === "sent") {
      say(
        openings.length === 0
          ? t("gm.editor.select.deleted", { count: ids.size })
          : t("gm.editor.select.deletedElements"),
      );
      setSpot(null);
    }
  };
  const removeSegment = () => {
    if (!spot || isHolding()) return;
    if (editing.commit(scene, deleteSegment(scene, spot.wallId, spot.index, newId)) === "sent") {
      say(t("gm.editor.select.segmentDeleted"));
      setSpot(null);
    }
  };
  const join = () => {
    if (wallIds.size < 2 || isHolding()) return;
    const result = editing.commit(scene, joinWalls(scene, wallIds));
    if (result === "unchanged") notify.info(t("gm.editor.select.cannotJoin"), "editor");
    if (result === "sent") say(t("gm.editor.select.joined"));
  };
  const change = (after: Scene) => {
    if (isHolding() || editing.commit(scene, after) !== "sent") return;
    say(describeElements(t, ids, after));
  };
  const setType = (type: OpeningType) => change(changeOpenings(scene, ids, withType(type)));
  const nextType = () => {
    const [first] = openings;
    const index = first ? OPENING_TYPES.indexOf(first.type) : -1;
    const type = OPENING_TYPES[(index + 1) % OPENING_TYPES.length];
    if (first && type) setType(type);
  };
  const splitHere = () => splitAt((pointer && !grab && spotAt(pointer)) || spot);

  const goToElement = (event: KeyboardEvent) => {
    // Elsewhere, and after the last one, it goes on to the next button as usual.
    if (!(event.target instanceof Element && event.target.closest(".gm-map-focus"))) return false;
    if (grab) return;
    const by = event.shiftKey ? -1 : 1;
    const all = [...scene.walls, ...scene.openings];
    const last = all.findIndex(({ id }) => id === [...ids].at(-1));
    const index = last < 0 && by < 0 ? all.length - 1 : last + by;
    const element = all[index];
    const [a, b] = element ? pointsOf(element) : [];
    if (!element || !a || !b) {
      choose(NOTHING);
      return false;
    }
    const point: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    moveCursor(point);
    select(new Set([element.id]), "points" in element ? { wallId: element.id, index: 0, point } : null); // prettier-ignore
  };
  const goToCorner = (by: 1 | -1) => () => {
    const element = [...scene.walls, ...scene.openings].find(({ id }) => id === [...ids].at(-1));
    if (!element || grab) return;
    const points = pointsOf(element);
    const here = pointer?.position;
    const last = points.findIndex(([x, y]) => here && x === here[0] && y === here[1]);
    const count = points.length;
    const index = last < 0 ? (by > 0 ? 0 : count - 1) : (last + by + count) % count;
    const point = points[index];
    if (!point) return;
    moveCursor(point);
    setSpot("points" in element ? { wallId: element.id, index: Math.min(index, count - 2), point } : null); // prettier-ignore
    say(
      t("points" in element ? "gm.editor.select.cornerOf" : "gm.editor.select.endOf", {
        number: index + 1,
        total: count,
        place: describePoint(t, point, scene),
      }),
    );
  };
  const cancel = () => {
    if (grab || box) {
      release();
      say(t("gm.editor.select.cancelled"));
    } else if (ids.size > 0) select(NOTHING, null);
  };
  useShortcuts([
    { keys: ["Tab"], name: t("gm.editor.select.nextWall"), run: goToElement },
    { keys: ["PageDown"], name: t("gm.editor.select.nextCorner"), run: goToCorner(1) },
    { keys: ["PageUp"], name: t("gm.editor.select.previousCorner"), run: goToCorner(-1) },
    { keys: ["Delete", "Backspace"], name: t("gm.editor.select.delete"), run: remove },
    { keys: ["X"], name: t("gm.editor.select.deleteSegment"), run: removeSegment },
    { keys: ["C"], name: t("gm.editor.select.split"), run: splitHere },
    { keys: ["J"], name: t("gm.editor.select.join"), run: join },
    { keys: ["T"], name: t("gm.editor.select.nextType"), run: nextType },
    { keys: ["O"], name: t("gm.editor.select.toggleDoors"), run: () => change(toggleDoors(scene, ids)) }, // prettier-ignore
    {
      keys: ["Ctrl+A"],
      name: t("gm.editor.select.all"),
      run: () => {
        if (!isHolding()) select(new Set([...scene.walls, ...scene.openings].map(({ id }) => id)), null); // prettier-ignore
      },
    },
    { keys: ["Escape"], name: t("gm.keys.escape"), run: cancel },
  ]);
  useToolHistory(grab || box ? { undo: cancel, redo: null } : null);
  const clearPreview = useRef(editing.preview);
  useEffect(() => {
    const clear = clearPreview.current;
    return () => clear(null);
  }, []);

  const found = pointer && !grab && !box ? find(pointer) : null;
  useMapCursor(grab ? "grabbing" : found ? "grab" : "default");

  const shown = moving?.after ?? scene;
  // In one drawing: of two, the one that was last empty would go over the other.
  const selected = useMemo(
    () => [
      ...selectedShapesOf(shown, ids),
      ...handlesOf(shown),
      ...shown.openings.filter(({ id }) => ids.has(id)).flatMap(endHandlesOf),
    ],
    [shown, ids],
  );
  const shapes: MapShape[] = [];
  const spotPoints = spotWall?.points.slice(spot?.index, (spot?.index ?? 0) + 2);
  if (spot && spotPoints && !moving) {
    shapes.push({ id: "segment", kind: "line", points: spotPoints, stroke: SEGMENT });
  }
  if (found?.kind === "corner" || found?.kind === "end") {
    const ring = { kind: "point", position: found.point, radius: 9 } as const;
    shapes.push({ ...ring, id: "ring-edge", stroke: EDGE }, { ...ring, id: "ring", stroke: HOVERED }); // prettier-ignore
  } else if (found) {
    const point = found.kind === "opening" ? found.point : found.spot.point;
    shapes.push({ id: "over", kind: "point", position: point, radius: 5, fill: HOVERED, stroke: { color: EDGE.color, width: 2 } }); // prettier-ignore
  }
  if (moving) shapes.push(...snapSign(moving.target.point, moving.target.to, scale));
  else if (pointer?.type === "key") shapes.push(...snapSign(pointer.position, "grid", scale));
  if (box) shapes.push({ id: "box", kind: "rect", rect: rectBetween(box.start, box.end), ...BOX });

  /** So that the next key is for the map. */
  const then = (run: () => void) => () => {
    run();
    focusMap();
  };
  return (
    <>
      <MapOverlay shapes={selected} layer="above" />
      <MapOverlay shapes={shapes} layer="above" />
      <p>{t("gm.editor.select.help")}</p>
      <p className="editor-count">{countElements(t, wallIds.size, openings.length)}</p>
      <div className="editor-actions">
        <Button aria-keyshortcuts="Delete" isBlocked={ids.size === 0} onClick={then(remove)}>
          {t("gm.editor.select.delete")}
        </Button>
        <Button aria-keyshortcuts="X" isBlocked={!spot} onClick={then(removeSegment)}>
          {t("gm.editor.select.deleteSegment")}
        </Button>
        <Button aria-keyshortcuts="C" isBlocked={!spot} onClick={then(() => splitAt(spot))}>
          {t("gm.editor.select.split")}
        </Button>
        <Button aria-keyshortcuts="J" isBlocked={wallIds.size < 2} onClick={then(join)}>
          {t("gm.editor.select.join")}
        </Button>
      </div>
      {openings.length > 0 && (
        <>
          <OpeningTypeButtons
            value={OPENING_TYPES.find((type) => openings.every((opening) => opening.type === type))}
            onChoose={(type) => then(() => setType(type))()}
          />
          {doors.length > 0 && (
            <div className="editor-actions" role="group" aria-label={t("gm.openings.state")}>
              {(["closed", "open"] as const).map((state) => (
                <Button
                  key={state}
                  aria-pressed={doors.every((door) => door.state === state)}
                  aria-keyshortcuts="O"
                  onClick={then(() => change(changeOpenings(scene, ids, withState(state))))}
                >
                  {t(`gm.openings.${state}`)}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
      <Button aria-pressed={isStretching} onClick={() => setIsStretching(!isStretching)}>
        {t("gm.editor.select.stretch")}
      </Button>
    </>
  );
}

export default {
  id: "select",
  order: 10,
  name: (t) => t("gm.editor.select.name"),
  key: "1",
  icon: (
    <Icon>
      <path d="M6 3.5l12.5 8-5.6 1.3 3.2 6-2.6 1.4-3.2-6L6 18z" />
    </Icon>
  ),
  Active: Select,
} satisfies EditorTool;
