import { pointSegmentDistance, segment } from "@lucerna/engine";
import {
  MAX_POINTS,
  type Language,
  type Light,
  type Opening,
  type Point,
  type Scene,
  type Wall,
} from "@lucerna/schema";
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
import { Button } from "../../components/buttons.tsx";
import { useNotify } from "../../components/notifications.tsx";
import { useIsLightShown } from "../../map/light-switch.ts";
import type { MapDragEvent, MapShape } from "../../rendering/map-view.ts";
import { AmbientLightButtons } from "../AmbientLight.tsx";
import { formatDistance } from "../../i18n/format.ts";
import { useGm } from "../gm-context.ts";
import { useMapCursor } from "../map-events.ts";
import { MapOverlay } from "../MapOverlay.tsx";
import { rectBetween } from "../selection.ts";
import { useShortcuts } from "../shortcuts.ts";
import { aim } from "./aim.ts";
import { countElements, describeAim, describeElements, describeLength, describePoint } from "./describe.ts"; // prettier-ignore
import { useEditor, useToolHistory } from "./editor-context.ts";
import { circlesOf, endHandlesOf, handlesOf, refusalSign, selectedLightsAndZones, selectedShapesOf, shapesOf, shapesOfLights, snapSign } from "./elements.ts"; // prettier-ignore
import { countAt, findAny, findSpot, idsInside, type FoundAny, type Spot } from "./find.ts";
import { aimLight, changeLights, circleHandle, duplicateLights, keepOffWalls, LIGHT_PRESETS, nextPreset, radiusOf, withCircle, withLook, type LightCircle, type LightLook } from "./lights.ts"; // prettier-ignore
import { LightNote, LightSettings } from "./LightSettings.tsx";
import { newId } from "./new-id.ts";
import { OpeningTypeButtons } from "./OpeningTypeButtons.tsx";
import { centerOf, changeOpenings, OPENING_TYPES, snapAlong, toggleDoors, withState, withType, type OpeningType } from "./openings.ts"; // prettier-ignore
import { useLive } from "./use-live.ts";
import { usePointer, type Aimed, type Pointer } from "./use-pointer.ts";
import { addCorner, outlinesOf, withOutline, zoneAround, zoneProblem } from "./zones.ts";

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
      /** The light that was taken, which goes where a light can be. */
      readonly isLight?: boolean;
    }
  /** `corner` is where the circle was taken. */
  | {
      readonly kind: "circle";
      readonly light: Light;
      readonly circle: LightCircle;
      readonly corner: Point;
    }
  | {
      readonly kind: "zoneCorner";
      readonly zoneId: string;
      readonly index: number;
      readonly corner: Point;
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
  /** Why it cannot be left there. */
  readonly problem?: string | undefined;
  /** The new size of a circle. */
  readonly label?: string;
}
/** A place on the outline of a zone: one of its corners, or on the side after it. */
interface ZoneSpot {
  readonly zoneId: string;
  readonly index: number;
  readonly point: Point;
  readonly isCorner: boolean;
}

const NOTHING: ReadonlySet<string> = new Set();
/** What is taken at a point, and not anywhere along a line. */
const RINGED = new Set<FoundAny["kind"]>(["corner", "end", "light", "zoneCorner"]);

/** Whether the corner, or a side there, is still in the outline. */
function isOnOutline(polygon: readonly Point[] | undefined, { index, point, isCorner }: ZoneSpot) {
  const [a, b] = [polygon?.[index], polygon?.[(index + 1) % polygon.length]];
  if (!a || !b) return false;
  const line = isCorner ? segment(a, a) : segment(a, b);
  return pointSegmentDistance(point[0], point[1], line) < 1e-3;
}

const LIGHT_IN_HAND = "next";
/** In squares. */
const RADIUS_STEP = { snapping: 0.5, free: 0.1 };
const MIN_RADIUS = 0.5;

function idOf(found: FoundAny): string {
  if ("spot" in found) return found.spot.wallId;
  if ("opening" in found) return found.opening.id;
  return "light" in found ? found.light.id : found.zone.id;
}

/** Where the keyboard can go on an element. */
function pointsOf(scene: Scene, id: string): readonly Point[] {
  const wall = scene.walls.find((other) => other.id === id);
  if (wall) return wall.points;
  const opening = scene.openings.find((other) => other.id === id);
  if (opening) return [opening.from, opening.to];
  const light = scene.lights.find((other) => other.id === id);
  if (light) return [light.position, circleHandle(light, "bright", scene), circleHandle(light, "dim", scene)]; // prettier-ignore
  return scene.zones.find((other) => other.id === id)?.polygon ?? [];
}

interface Props {
  readonly scene: Scene;
  /** For the tool of the lights: only they can be taken, and a click on an empty place puts one. */
  readonly placing?: { readonly look: LightLook; readonly setLook: (look: LightLook) => void };
}

/** Selects, moves and changes what is on the map. */
export function Selection({ scene, placing }: Props) {
  const { t, i18n } = useTranslation();
  const { editing, state } = useGm();
  const { say, focusMap } = useEditor();
  const notify = useNotify();
  const [chosen, choose] = useState(NOTHING);
  /** The light just placed stays selected, but what is chosen then is for the next one. */
  const [placedId, setPlacedId] = useState<string | null>(null);
  /** Where a wall was last clicked: its segment can be deleted, and the wall divided there. */
  const [lastSpot, setSpot] = useState<Spot | null>(null);
  const [grab, setGrab, readGrab] = useLive<Grab | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [box, setBox, readBox] = useLive<{ start: Point; end: Point } | null>(null);
  const [isStretching, setIsStretching] = useState(true);
  const [lastZoneSpot, setZoneSpot] = useState<ZoneSpot | null>(null);
  const isLightShown = useIsLightShown();

  const isForLights = placing !== undefined;
  /** What this tool can take. */
  const own = useMemo(
    () => (isForLights ? { ...scene, walls: [], openings: [], zones: [] } : scene),
    [scene, isForLights],
  );
  const all = useMemo(
    () => [own.walls, own.openings, own.lights, own.zones].flat().map(({ id }) => id),
    [own],
  );

  // Another window can have deleted some of them.
  const ids = useMemo(() => new Set(all.filter((id) => chosen.has(id))), [all, chosen]);
  const wallIds = useMemo(
    () => new Set(scene.walls.map(({ id }) => id).filter((id) => ids.has(id))),
    [scene.walls, ids],
  );
  const openings = scene.openings.filter(({ id }) => ids.has(id));
  const lights = scene.lights.filter(({ id }) => ids.has(id));
  /** Those that the settings change. */
  const changedLights = lights.filter(({ id }) => id !== placedId);
  const zones = scene.zones.filter(({ id }) => ids.has(id));
  const doors = openings.filter((opening) => opening.type === "door");
  const spotWall = lastSpot && scene.walls.find(({ id }) => id === lastSpot.wallId);
  const spot = spotWall && lastSpot.index < spotWall.points.length - 1 ? lastSpot : null;

  const spotZone = zones.find(({ id }) => id === lastZoneSpot?.zoneId);
  /** Another window, or an undo, can have moved it. */
  const zoneSpot =
    lastZoneSpot && isOnOutline(spotZone?.polygon, lastZoneSpot) ? lastZoneSpot : null;

  const find = ({ position, type }: Pointer, isClick = false) =>
    findAny(own, position, {
      reach: REACH[type] / scale,
      selected: ids,
      onlyHandles: isClick || type === "key",
    });
  const select = (next: ReadonlySet<string>, at: Spot | ZoneSpot | null) => {
    choose(next);
    setPlacedId(null);
    setSpot(at && "wallId" in at ? at : null);
    setZoneSpot(at && "zoneId" in at ? at : null);
    say(describeElements(t, next, scene));
  };
  const spotOf = (found: FoundAny): Spot | ZoneSpot | null => {
    if ("spot" in found) return found.spot;
    if (!("zone" in found)) return null;
    const { zone, index, point } = found;
    return { zoneId: zone.id, index, point, isCorner: found.kind === "zoneCorner" };
  };
  const pick = (found: FoundAny | null, isAdding: boolean) => {
    if (!found) {
      if (!isAdding) select(NOTHING, null);
      return;
    }
    const id = idOf(found);
    const at = spotOf(found);
    if (!isAdding) return select(new Set([id]), at);
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    select(next, next.has(id) ? at : null);
  };

  const take = (found: FoundAny, start: Point): Grab => {
    const before = scene;
    if (found.kind === "corner") return { kind: "corner", before, start, corner: found.point };
    if (found.kind === "end") {
      const { opening, end, point: corner } = found;
      return { kind: "end", before, start, opening, end, corner };
    }
    if (found.kind === "circle") {
      const { light, circle, point: corner } = found;
      return { kind: "circle", before, start, light, circle, corner };
    }
    const id = idOf(found);
    const isChosen = ids.has(id);
    if (!isChosen) select(new Set([id]), spotOf(found));
    if (found.kind === "zoneCorner") {
      const { index, point: corner } = found;
      return { kind: "zoneCorner", before, start, zoneId: id, index, corner };
    }
    const moved = isChosen ? ids : new Set([id]);
    if (found.kind === "opening") {
      const [wall] = isChosen ? scene.walls.filter((other) => ids.has(other.id)) : [];
      const { opening } = found;
      // With a wall, its corner is what snaps.
      const corner = wall?.points[0] ?? centerOf(opening);
      return { kind: "elements", before, start, ids: moved, corner, opening: wall ? undefined : opening }; // prettier-ignore
    }
    if (found.kind === "light") {
      return { kind: "elements", before, start, ids: moved, corner: found.point, isLight: true };
    }
    if ("zone" in found) {
      const { polygon } = found.zone;
      const away = ([x, y]: Point) => Math.hypot(x - found.point[0], y - found.point[1]);
      const corner = polygon.reduce((a, b) => (away(b) < away(a) ? b : a), polygon[0] ?? start);
      return { kind: "elements", before, start, ids: moved, corner };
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
  const resizeCircle = (held: Extract<Grab, { kind: "circle" }>, pointer: Aimed): Moving => {
    const { before, start, light, circle } = held;
    const { size } = before.grid;
    const from = ([x, y]: Pointer["position"]) =>
      Math.hypot(x - light.position[0], y - light.position[1]) / size;
    // Taken a little beside the line, it does not jump to the pointer.
    const wanted = radiusOf(light, circle) + from(pointer.position) - from(start);
    const step = pointer.isSnapping ? RADIUS_STEP.snapping : RADIUS_STEP.free;
    const radius = Math.max(MIN_RADIUS, Math.round(wanted / step) * step);
    const after = changeLights(before, new Set([light.id]), (old) =>
      withCircle(old, circle, radius),
    );
    const next = after.lights.find(({ id }) => id === light.id) ?? light;
    const reached = radiusOf(next, circle);
    return {
      after,
      target: { point: circleHandle(next, circle, before), to: null },
      label: `${describeLength(t, reached * size, before)} (${formatDistance(reached, i18n.language as Language, state.campaign.distanceUnit)})`, // prettier-ignore
    };
  };
  const moveZoneCorner = (
    { before, zoneId, index, corner }: Extract<Grab, { kind: "zoneCorner" }>,
    pointer: Aimed,
    wanted: Point,
  ): Moving => {
    const others = outlinesOf(before.zones.filter(({ id }) => id !== zoneId));
    const target = aim({ ...before, walls: [...before.walls, ...others] }, wanted, {
      scale,
      isSnapping: pointer.isSnapping,
      isTouch: pointer.type === "touch",
      straightFrom: pointer.isStraight ? corner : undefined,
    });
    const polygon = before.zones.find(({ id }) => id === zoneId)?.polygon ?? [];
    const moved = polygon.with(index, target.point);
    const problem = zoneProblem(moved);
    return {
      after: withOutline(before, zoneId, moved),
      target,
      problem: problem ? t(`gm.editor.zones.${problem}`, { max: MAX_POINTS }) : undefined,
    };
  };
  const moveTo = (held: Grab, pointer: Aimed): Moving => {
    const moving = moveWith(held, pointer);
    if (held.kind !== "elements") return moving;
    // Those that come along can end on a wall, or a wall can come on them.
    return { ...moving, after: keepOffWalls(moving.after, held.ids, pointer.isSnapping) };
  };
  const moveWith = (held: Grab, pointer: Aimed): Moving => {
    const { before, start, corner } = held;
    const { position } = pointer;
    const wanted: Point = [corner[0] + position[0] - start[0], corner[1] + position[1] - start[1]];
    if (held.kind === "circle") return resizeCircle(held, pointer);
    if (held.kind === "zoneCorner") return moveZoneCorner(held, pointer, wanted);
    const opening = held.kind === "corner" ? undefined : held.opening;
    if (opening) return moveAlong(held, opening, wanted, pointer.isSnapping);
    const ids = held.kind === "elements" ? held.ids : NOTHING;
    if (held.kind === "elements" && held.isLight) {
      const target = aimLight(before, wanted, { scale, isSnapping: pointer.isSnapping }, ids);
      const by: Point = [target.point[0] - corner[0], target.point[1] - corner[1]];
      return { after: moveElements(before, ids, by, { stretch: isStretching }), target };
    }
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
    const { after, target, problem, label } = moveTo(held, pointer);
    release();
    if (problem) {
      notify.info(problem, "editor");
      return say(problem);
    }
    if (editing.commit(held.before, after) !== "sent") return;
    setSpot(null);
    setPlacedId(null);
    if (held.kind === "zoneCorner") {
      setZoneSpot({ zoneId: held.zoneId, index: held.index, point: target.point, isCorner: true });
    }
    if (label) return say(label);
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
    const inside = idsInside(own, rectBetween(from, pointer.position));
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
  const spotAt = (pointer: Aimed, walls: readonly Wall[] = scene.walls): Spot | null => {
    const source = { ...scene, walls: [...walls] };
    const near = findSpot(source, pointer.position, REACH[pointer.type] / scale);
    if (!near) return null;
    const { point, to } = aim(source, near.point, { scale, isSnapping: pointer.isSnapping });
    return (to === "wall" && findSpot(source, point, 0.01)) || near;
  };
  const setOutline = (zoneId: string, polygon: Point[], next: ZoneSpot | null, text: string) => {
    const problem = zoneProblem(polygon);
    if (problem) {
      notify.info(t(`gm.editor.zones.${problem}`, { max: MAX_POINTS }), "editor");
      return say(t(`gm.editor.zones.${problem}`, { max: MAX_POINTS }));
    }
    if (editing.commit(scene, withOutline(scene, zoneId, polygon)) !== "sent") return;
    setZoneSpot(next);
    say(text);
  };
  const addCornerAt = ({ index, point }: Omit<Spot, "wallId">, zoneId: string) => {
    const zone = scene.zones.find(({ id }) => id === zoneId);
    if (!zone || isHolding()) return;
    const polygon = addCorner(zone.polygon, { index, point });
    if (polygon === zone.polygon) return say(t("gm.editor.on.corner"));
    const added = { zoneId, index: index + 1, point, isCorner: true };
    setOutline(zoneId, polygon, added, t("gm.editor.zones.cornerAdded"));
  };
  const removeCorner = () => {
    if (!spotZone || !zoneSpot?.isCorner || isHolding()) return;
    const polygon = spotZone.polygon.toSpliced(zoneSpot.index, 1);
    setOutline(spotZone.id, polygon, null, t("gm.editor.zones.cornerRemoved"));
  };
  const placeLight = (pressed: Aimed, { look }: NonNullable<Props["placing"]>) => {
    const { point } = aimLight(scene, pressed.position, { scale, isSnapping: pressed.isSnapping });
    const light: Light = { id: newId(), position: point, ...look };
    const after = { ...scene, lights: [...scene.lights, light] };
    if (editing.commit(scene, after) !== "sent") return;
    choose(new Set([light.id]));
    setPlacedId(light.id);
    say(`${t("gm.editor.lights.placed")} ${describeElements(t, new Set([light.id]), after)}`);
  };

  const {
    pointer,
    scale,
    moveTo: moveCursor,
  } = usePointer(scene, {
    onPress: (pressed, hasShift) => {
      const held = readGrab();
      if (held) return drop(held, pressed);
      const found = find(pressed, true);
      if (!found && placing && !hasShift) return placeLight(pressed, placing);
      const isAgain = found && ids.has(idOf(found)) && !hasShift;
      // From the keyboard there is no drag: Enter takes and Enter leaves.
      if (
        pressed.type === "key" &&
        found &&
        !hasShift &&
        (found.kind === "corner" || found.kind === "zoneCorner" || isAgain)
      ) {
        setGrab(take(found, [...pressed.position]));
        if (found.kind === "corner") {
          say(t("gm.editor.select.cornerTaken", { count: countAt(scene, found.point) }));
        } else if (found.kind === "end") say(t("gm.editor.select.endTaken"));
        else if (found.kind === "circle") say(t("gm.editor.lights.circleTaken"));
        else if (found.kind === "zoneCorner") say(t("gm.editor.zones.cornerTaken"));
        else if (wallIds.size < ids.size) say(t("gm.editor.select.taken"));
        else say(t("gm.editor.select.wallsTaken", { count: ids.size }));
        return;
      }
      // The inside of a zone is an empty place for a drag, but a click there is for the zone.
      const around = !found && zoneAround(own.zones, [...pressed.position]);
      if (around) {
        const next = new Set(hasShift ? ids : []);
        if (!(hasShift && next.delete(around.id))) next.add(around.id);
        return select(next, null);
      }
      pick(found, hasShift);
    },
    enterName: t(isForLights ? "gm.editor.lights.enter" : "gm.editor.select.enter"),
    onDoubleClick: (pressed) => {
      const found = find(pressed);
      if (found && "spot" in found) splitAt(spotAt(pressed));
      if (found?.kind !== "zone") return;
      const at = spotAt(pressed, outlinesOf([found.zone]));
      if (at) addCornerAt(at, found.zone.id);
    },
    onDrag: followDrag,
    onCursor: (cursor) => {
      const held = readGrab();
      if (held) return say(describeAim(t, follow(held, cursor).target, scene));
      const found = find(cursor);
      const place = describePoint(t, cursor.position, scene);
      if (!found) return say(place);
      if (found.kind === "corner") return say(`${place}. ${t("gm.editor.on.corner")}`);
      if (found.kind === "zoneCorner") return say(`${place}. ${t("gm.editor.zones.onCorner")}`);
      if (found.kind === "end") return say(`${place}. ${t("gm.editor.on.end")}`);
      if (found.kind === "circle") return say(`${place}. ${t(`gm.editor.lights.on.${found.circle}`)}`); // prettier-ignore
      say(`${place}. ${describeElements(t, new Set([idOf(found)]), scene)}`);
    },
  });

  const remove = () => {
    if (ids.size === 0 || isHolding()) return;
    if (editing.commit(scene, deleteElements(scene, ids), ids) === "sent") {
      say(
        wallIds.size === ids.size
          ? t("gm.editor.select.deleted", { count: ids.size })
          : t("gm.editor.select.deletedElements"),
      );
      setSpot(null);
      setZoneSpot(null);
    }
  };
  const duplicate = () => {
    if (lights.length === 0 || isHolding()) return;
    const { scene: after, added } = duplicateLights(scene, ids, newId);
    if (editing.commit(scene, after) !== "sent") return;
    choose(added);
    setPlacedId(null);
    say(`${t("gm.editor.lights.duplicated")} ${describeElements(t, added, after)}`);
  };
  const removeSegment = () => {
    if (zoneSpot) return removeCorner();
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
  const setLook = (look: Partial<LightLook>) => {
    // The next light is as the last one.
    placing?.setLook({ ...placing.look, ...look });
    if (changedLights.length > 0) change(changeLights(scene, ids, withLook(look)));
    else if (lights.length > 0) select(NOTHING, null);
  };
  const looks = changedLights.length > 0 ? changedLights : placing ? [placing.look] : [];
  const nextType = () => {
    if (looks.length > 0 && openings.length === 0) {
      const preset = nextPreset(looks);
      setLook(LIGHT_PRESETS[preset]);
      if (changedLights.length === 0) say(t(`gm.editor.lights.preset.${preset}`));
      return;
    }
    const [first] = openings;
    const index = first ? OPENING_TYPES.indexOf(first.type) : -1;
    const type = OPENING_TYPES[(index + 1) % OPENING_TYPES.length];
    if (first && type) setType(type);
  };
  const splitHere = () => {
    const at = pointer && !grab ? spotAt(pointer, outlinesOf(zones)) : null;
    if (at) addCornerAt(at, at.wallId);
    else if (zoneSpot) addCornerAt(zoneSpot, zoneSpot.zoneId);
    else splitAt((pointer && !grab && spotAt(pointer)) || spot);
  };

  const goToElement = (event: KeyboardEvent) => {
    // Elsewhere, and after the last one, it goes on to the next button as usual.
    if (!(event.target instanceof Element && event.target.closest(".gm-map-focus"))) return false;
    if (grab) return;
    const by = event.shiftKey ? -1 : 1;
    const last = all.findIndex((id) => id === [...ids].at(-1));
    const index = last < 0 && by < 0 ? all.length - 1 : last + by;
    const id = all[index];
    if (id === undefined) {
      choose(NOTHING);
      return false;
    }
    const [a, b] = pointsOf(scene, id);
    if (!a || !b) return;
    const isLight = scene.lights.some((light) => light.id === id);
    const point: Point = isLight ? a : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    moveCursor(point);
    const isWall = scene.walls.some((wall) => wall.id === id);
    const isZone = scene.zones.some((zone) => zone.id === id);
    const at = { index: 0, point };
    if (isWall) select(new Set([id]), { ...at, wallId: id });
    else select(new Set([id]), isZone ? { ...at, zoneId: id, isCorner: false } : null);
  };
  const goToCorner = (by: 1 | -1) => () => {
    const id = [...ids].at(-1);
    if (id === undefined || grab) return;
    const points = pointsOf(scene, id);
    const here = pointer?.position;
    const last = points.findIndex(([x, y]) => here && x === here[0] && y === here[1]);
    const count = points.length;
    const index = last < 0 ? (by > 0 ? 0 : count - 1) : (last + by + count) % count;
    const point = points[index];
    if (!point) return;
    moveCursor(point);
    const isWall = scene.walls.some((wall) => wall.id === id);
    const isZone = scene.zones.some((zone) => zone.id === id);
    setSpot(isWall ? { wallId: id, index: Math.min(index, count - 2), point } : null);
    setZoneSpot(isZone ? { zoneId: id, index, point, isCorner: true } : null);
    const place = describePoint(t, point, scene);
    if (lights.some((light) => light.id === id)) {
      const part = (["center", "bright", "dim"] as const)[index] ?? "center";
      return say(`${place}. ${t(`gm.editor.lights.on.${part}`)}`);
    }
    say(
      t(isWall || isZone ? "gm.editor.select.cornerOf" : "gm.editor.select.endOf", {
        number: index + 1,
        total: count,
        place,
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
    { keys: ["Ctrl+D"], name: t("gm.editor.lights.duplicate"), run: duplicate },
    {
      keys: ["Ctrl+A"],
      name: t("gm.editor.select.all"),
      run: () => {
        if (!isHolding()) select(new Set(all), null);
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
  useMapCursor(grab ? "grabbing" : found ? "grab" : isForLights ? "crosshair" : "default");

  const shown = moving?.after ?? scene;
  // In one drawing: of two, the one that was last empty would go over the other.
  const selected = useMemo(() => {
    const { below, above } = selectedLightsAndZones(shown, ids);
    return [
      ...below,
      // The outline of a zone often runs over the doors of its walls.
      ...(below.length > 0 ? shapesOf({ walls: [], openings: shown.openings }, "editor") : []),
      ...selectedShapesOf(shown, ids),
      ...(isForLights ? [] : handlesOf(shown)),
      ...shown.openings.filter(({ id }) => ids.has(id)).flatMap(endHandlesOf),
      ...above,
    ];
  }, [shown, ids, isForLights]);
  const shapes: MapShape[] = [];
  const spotPoints = spotWall?.points.slice(spot?.index, (spot?.index ?? 0) + 2);
  if (spot && spotPoints && !moving) {
    shapes.push({ id: "segment", kind: "line", points: spotPoints, stroke: SEGMENT });
  }
  if (zoneSpot?.isCorner && !moving) {
    const ring = { kind: "point", position: zoneSpot.point, radius: 7 } as const;
    shapes.push({ ...ring, id: "zone-corner", fill: HOVERED, stroke: { color: EDGE.color, width: 2 } }); // prettier-ignore
  }
  if (placing && pointer && !found && !grab && !box) {
    const { point } = aimLight(scene, pointer.position, { scale, isSnapping: pointer.isSnapping });
    const next: Light = { id: LIGHT_IN_HAND, position: point, ...placing.look };
    shapes.push(...circlesOf(next, scene.grid.size), ...shapesOfLights([next]));
  }
  if (found && RINGED.has(found.kind) && "point" in found) {
    const ring = { kind: "point", position: found.point, radius: 9 } as const;
    shapes.push({ ...ring, id: "ring-edge", stroke: EDGE }, { ...ring, id: "ring", stroke: HOVERED }); // prettier-ignore
  } else if (found) {
    const point = "spot" in found ? found.spot.point : found.point;
    shapes.push({ id: "over", kind: "point", position: point, radius: 5, fill: HOVERED, stroke: { color: EDGE.color, width: 2 } }); // prettier-ignore
  }
  if (moving?.problem) shapes.push(...refusalSign(moving.target.point, moving.problem, scale));
  else if (moving) shapes.push(...snapSign(moving.target.point, moving.target.to, scale));
  else if (pointer?.type === "key") shapes.push(...snapSign(pointer.position, "grid", scale));
  if (moving?.label) {
    shapes.push({ id: "radius", kind: "label", position: moving.target.point, offset: [0, -24], text: moving.label, color: "#ffffff" }); // prettier-ignore
  }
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
      <p>{t(isForLights ? "gm.editor.lights.help" : "gm.editor.select.help")}</p>
      {(isForLights || lights.length > 0) && (
        <LightNote isDay={scene.ambientLight === "day"} isHidden={!isLightShown} />
      )}
      <p className="editor-count">{countElements(t, ids, scene)}</p>
      {looks.length > 0 && (
        <LightSettings
          key={changedLights.map(({ id }) => id).join()}
          looks={looks}
          onChange={setLook}
          onPreview={(look) => {
            if (isHolding()) return;
            editing.preview(
              look && changedLights.length > 0 ? changeLights(scene, ids, withLook(look)) : null,
            );
          }}
        />
      )}
      <div className="editor-actions">
        <Button aria-keyshortcuts="Delete" isBlocked={ids.size === 0} onClick={then(remove)}>
          {t("gm.editor.select.delete")}
        </Button>
        {(isForLights || lights.length > 0) && (
          <Button
            aria-keyshortcuts="Control+D"
            isBlocked={lights.length === 0}
            onClick={then(duplicate)}
          >
            {t("gm.editor.lights.duplicate")}
          </Button>
        )}
        {wallIds.size > 0 && (
          <>
            <Button aria-keyshortcuts="X" isBlocked={!spot} onClick={then(removeSegment)}>
              {t("gm.editor.select.deleteSegment")}
            </Button>
            <Button aria-keyshortcuts="C" isBlocked={!spot} onClick={then(() => splitAt(spot))}>
              {t("gm.editor.select.split")}
            </Button>
            <Button aria-keyshortcuts="J" isBlocked={wallIds.size < 2} onClick={then(join)}>
              {t("gm.editor.select.join")}
            </Button>
          </>
        )}
        {zones.length > 0 && (
          <>
            <Button
              aria-keyshortcuts="C"
              isBlocked={!zoneSpot || zoneSpot.isCorner}
              onClick={then(() => zoneSpot && addCornerAt(zoneSpot, zoneSpot.zoneId))}
            >
              {t("gm.editor.zones.addCorner")}
            </Button>
            <Button
              aria-keyshortcuts="X"
              isBlocked={!zoneSpot?.isCorner}
              onClick={then(removeCorner)}
            >
              {t("gm.editor.zones.removeCorner")}
            </Button>
          </>
        )}
      </div>
      {zones.length > 0 && <p className="gm-panel-help">{t("gm.editor.zones.selected")}</p>}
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
      {wallIds.size > 0 && (
        <Button aria-pressed={isStretching} onClick={() => setIsStretching(!isStretching)}>
          {t("gm.editor.select.stretch")}
        </Button>
      )}
      {isForLights && <AmbientLightButtons scene={scene} onChosen={say} />}
    </>
  );
}
