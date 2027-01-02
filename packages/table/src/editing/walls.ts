import { distance, EPSILON, segment, segmentIntersection } from "@lucerna/engine";
import type { Opening, Point, Wall } from "@lucerna/schema";
import {
  clampToImage,
  cleanPoints,
  closestPoint,
  distanceTo,
  isSame,
  pointAt,
  project,
  stretchesOf,
  type Element,
  type Geometry,
  type NewId,
  type Stretch,
} from "./geometry.ts";
import { carryOpenings, hostOf, keepOnWalls, slideOpening, type Moved } from "./openings.ts";

const allStretches = (walls: readonly Wall[]) => walls.flatMap(({ points }) => stretchesOf(points));

/** Adds a wall, such as the one of the pen. Without any length it adds nothing. */
export function addWall<Scene extends Geometry>(
  scene: Scene,
  points: readonly Point[],
  id: string,
): Scene {
  const clean = cleanPoints(points.map((point) => clampToImage(point, scene.image)));
  if (!clean) return scene;
  return { ...scene, walls: [...scene.walls, { id, points: clean }] };
}

/** Moves the points of the walls, and the openings with them. */
function movePoints<Scene extends Geometry>(
  scene: Scene,
  move: (point: Point, wall: Wall) => Point,
): Scene {
  const stretches: (Stretch | Moved)[] = [];
  const walls = scene.walls.flatMap((wall) => {
    const points = wall.points.map((point) => move(point, wall));
    const isMoved = points.some((point, index) => point !== wall.points[index]);
    const to = stretchesOf(points);
    for (const [index, stretch] of stretchesOf(wall.points).entries()) {
      const moved = to[index];
      const stays = !moved || (moved.a === stretch.a && moved.b === stretch.b);
      stretches.push(stays ? stretch : { ...stretch, to: moved });
    }
    if (!isMoved) return wall;
    const clean = cleanPoints(points);
    return clean ? { ...wall, points: clean } : [];
  });
  const openings = carryOpenings(scene.openings, stretches, { ...scene, walls });
  return { ...scene, walls, openings };
}

/** Where some places of the walls go. A point belongs to a place within the rounding error. */
class Shifts {
  /** By whole pixel, because the preview looks for every point of the map at each movement. */
  readonly #columns = new Map<number, { from: Point; to: Point }[]>();

  set(from: Point, to: Point): void {
    const known = this.#find(from);
    if (known) {
      known.to = to;
      return;
    }
    const column = this.#columns.get(Math.floor(from[0]));
    if (column) column.push({ from, to });
    else this.#columns.set(Math.floor(from[0]), [{ from, to }]);
  }

  find(point: Point): Point | undefined {
    return this.#find(point)?.to;
  }

  #find(point: Point) {
    const [first, last] = [Math.floor(point[0] - EPSILON), Math.floor(point[0] + EPSILON)];
    const find = (column: number) =>
      this.#columns.get(column)?.find(({ from }) => isSame(from, point));
    return find(first) ?? (last === first ? undefined : find(last));
  }
}

/** The rectangle comes first, because most walls are far from a point. */
const isOn = ({ a, b }: Stretch, point: Point) =>
  point[0] >= Math.min(a[0], b[0]) - EPSILON &&
  point[0] <= Math.max(a[0], b[0]) + EPSILON &&
  point[1] >= Math.min(a[1], b[1]) - EPSILON &&
  point[1] <= Math.max(a[1], b[1]) + EPSILON &&
  distanceTo({ a, b }, point) <= EPSILON;

/** Walls that end on each other in a circle settle little by little. Most maps need two or three rounds. */
const MAX_ROUNDS = 200;
const SETTLED = EPSILON / 100;

/**
 * Adds to the shifts the points of walls that end along a piece that moves, and then those along the pieces
 * that this turns. Both ends of a piece can move in different rounds, so each place is worked out again from
 * the original one until none changes.
 */
function addAttached(walls: readonly Wall[], shifts: Shifts, moving: ReadonlySet<string>): void {
  const points = walls.filter(({ id }) => !moving.has(id)).flatMap((wall) => wall.points);
  if (points.length === 0) return;
  const stretches = allStretches(walls).filter(({ a, b }) => !isSame(a, b));
  const waiting = new Set(stretches);
  const attached: { point: Point; hosts: Stretch[] }[] = [];
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const moved = [...waiting].filter(({ a, b }) => shifts.find(a) ?? shifts.find(b));
    for (const stretch of moved) {
      waiting.delete(stretch);
      for (const point of points) {
        if (!isOn(stretch, point) || shifts.find(point)) continue;
        const hosts = stretches.filter((other) => isOn(other, point) && !isSame(other.a, point) && !isSame(other.b, point)); // prettier-ignore
        attached.push({ point, hosts });
        shifts.set(point, point);
      }
    }
    let isSettled = moved.length === 0;
    for (const { point, hosts } of attached) {
      const place = placeOnHosts(point, hosts, shifts);
      if (distance(place, shifts.find(point) ?? point) <= SETTLED) continue;
      shifts.set(point, place);
      isSettled = false;
    }
    if (isSettled) return;
  }
}

/**
 * Where a point goes with the pieces of wall it is along. It stays if all still pass there. Otherwise it keeps
 * its place in proportion on the one that moved, or goes where they cross now. If there is no place on all
 * of them, it stays on one that did not move.
 */
function placeOnHosts(point: Point, hosts: readonly Stretch[], shifts: Shifts): Point {
  const now = hosts.map(({ a, b }) => ({ a: shifts.find(a) ?? a, b: shifts.find(b) ?? b }));
  const isOnAll = (place: Point) => now.every((host) => isOn(host, place));
  if (isOnAll(point)) return point;
  const index = now.findIndex((host) => !isOn(host, point));
  const [host, to] = [hosts[index], now[index]];
  if (!host || !to) return point;
  const scale = distance(to.a, to.b) / distance(host.a, host.b);
  const place = isSame(to.a, to.b) ? to.a : pointAt(to, project(host, point).along * scale);
  if (isOnAll(place)) return place;
  for (const other of now) {
    const shared = segmentIntersection(segment(to.a, to.b), segment(other.a, other.b));
    if (shared?.kind !== "point") continue;
    const crossing: Point = [shared.point[0], shared.point[1]];
    if (isOnAll(crossing)) return crossing;
  }
  return now.some((other) => isOn(other, point)) ? point : place;
}

/**
 * Moves a corner with every wall that has a point there, and the ends of other walls along them. A wall
 * left without length goes away. While dragging, always start from the scene before the drag: otherwise
 * what shrinks does not grow back.
 */
export function moveCorner<Scene extends Geometry>(scene: Scene, from: Point, to: Point): Scene {
  const target = clampToImage(to, scene.image);
  if (isSame(from, target)) return scene;
  const shifts = new Shifts();
  shifts.set(from, target);
  addAttached(scene.walls, shifts, new Set());
  return movePoints(scene, (point) => shifts.find(point) ?? point);
}

/**
 * Moves whole elements by the same distance, as far as all of them stay inside the image. Walls take
 * their openings along; an opening chosen without its wall slides along it. With `stretch`, the other walls
 * joined to those that move follow with that end, otherwise they come apart.
 */
export function moveElements<Scene extends Geometry>(
  scene: Scene,
  ids: ReadonlySet<string>,
  [dx, dy]: Point,
  { stretch }: { stretch: boolean },
): Scene {
  const chosen = ({ id }: Element) => ids.has(id);
  const walls = scene.walls.filter(chosen);
  const corners = walls.flatMap(({ points }) => points);
  const before = allStretches(scene.walls);
  const points = [
    ...corners,
    ...scene.lights.filter(chosen).map(({ position }) => position),
    ...scene.zones.filter(chosen).flatMap(({ polygon }) => polygon),
    ...scene.openings
      .filter((opening) => chosen(opening) && !hostOf(opening, before))
      .flatMap(({ from, to }) => [from, to]),
  ];
  const limit = (by: number, axis: 0 | 1, side: number) => {
    let low = side;
    let high = 0;
    for (const point of points) {
      low = Math.min(low, point[axis]);
      high = Math.max(high, point[axis]);
    }
    return points.length === 0 ? by : Math.min(side - high, Math.max(-low, by));
  };
  const x = limit(dx, 0, scene.image.width);
  const y = limit(dy, 1, scene.image.height);
  if (x === 0 && y === 0) return scene;

  // A sum can end a rounding error outside the image.
  const move = (point: Point) => clampToImage([point[0] + x, point[1] + y], scene.image);
  let moved = scene;
  if (walls.length > 0) {
    const shifts = new Shifts();
    if (stretch) {
      for (const corner of corners) shifts.set(corner, move(corner));
      addAttached(scene.walls, shifts, ids);
    }
    moved = movePoints(scene, (point, wall) =>
      ids.has(wall.id) ? move(point) : (shifts.find(point) ?? point),
    );
  }
  moved = {
    ...moved,
    lights: scene.lights.map((light) =>
      chosen(light) ? { ...light, position: move(light.position) } : light,
    ),
    zones: scene.zones.map((zone) =>
      chosen(zone) ? { ...zone, polygon: zone.polygon.map(move) } : zone,
    ),
  };

  // The one that goes first leaves its place to the one behind it.
  const own = scene.openings
    .filter((opening) => chosen(opening) && moved.openings.includes(opening))
    .map((opening) => ({ opening, center: centerOf(opening) }))
    .sort((a, b) => b.center[0] * x + b.center[1] * y - (a.center[0] * x + a.center[1] * y));
  const stretches = own.length > 0 ? allStretches(moved.walls) : [];
  for (const { opening, center } of own) {
    moved = hostOf(opening, stretches)
      ? slideOpening(moved, opening.id, [center[0] + x, center[1] + y])
      : replaceOpening(moved, { ...opening, from: move(opening.from), to: move(opening.to) });
  }
  return moved;
}

const centerOf = ({ from, to }: Opening): Point => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];

function replaceOpening<Scene extends Geometry>(scene: Scene, opening: Opening): Scene {
  const openings = scene.openings.map((other) => (other.id === opening.id ? opening : other));
  return { ...scene, openings };
}

/** Takes away elements of any kind. The openings on a wall go with it, unless another wall is there. */
export function deleteElements<Scene extends Geometry>(
  scene: Scene,
  ids: ReadonlySet<string>,
): Scene {
  const stays = ({ id }: Element) => !ids.has(id);
  return withWalls(
    {
      ...scene,
      openings: scene.openings.filter(stays),
      lights: scene.lights.filter(stays),
      zones: scene.zones.filter(stays),
    },
    scene.walls.filter(stays),
  );
}

function withWalls<Scene extends Geometry>(scene: Scene, walls: Wall[]): Scene {
  const openings = keepOnWalls(scene.openings, allStretches(scene.walls), scene.openings, {
    walls,
  });
  return { ...scene, walls, openings };
}

/**
 * Deletes the piece of a wall between the points `index` and `index + 1`. What is after it becomes
 * another wall, with a new id; a closed wall only opens.
 */
export function deleteSegment<Scene extends Geometry>(
  scene: Scene,
  wallId: string,
  index: number,
  newId: NewId,
): Scene {
  const wall = scene.walls.find(({ id }) => id === wallId);
  if (!wall || index < 0 || index >= wall.points.length - 1) return scene;
  const before = wall.points.slice(0, index + 1);
  const after = wall.points.slice(index + 1);
  const [start, end] = [wall.points[0], wall.points.at(-1)];
  if (start && end && isSame(start, end)) {
    return replaceWall(scene, wall, [[...after, ...before.slice(1)]], newId);
  }
  return replaceWall(scene, wall, [before, after], newId);
}

/** The first part that is a wall keeps the id. */
function replaceWall<Scene extends Geometry>(
  scene: Scene,
  wall: Wall,
  parts: Point[][],
  newId: NewId,
): Scene {
  const [first, ...others] = parts
    .map(cleanPoints)
    .filter((points) => points !== undefined)
    .map((points, index) => ({ ...wall, id: index === 0 ? wall.id : newId(), points }));
  const walls = scene.walls.flatMap((other) => (other === wall ? (first ?? []) : other));
  return withWalls(scene, [...walls, ...others]);
}

/**
 * Divides a wall in two, joined where it is nearest to a point. Inside an opening it is divided at the
 * nearest end of it instead. At the ends of the wall there is nothing to divide.
 */
export function splitWall<Scene extends Geometry>(
  scene: Scene,
  wallId: string,
  point: Point,
  newId: NewId,
): Scene {
  const wall = scene.walls.find(({ id }) => id === wallId);
  if (!wall) return scene;
  let index = -1;
  let stretch: Stretch | undefined;
  let nearest = Infinity;
  for (const [i, other] of stretchesOf(wall.points).entries()) {
    const away = distanceTo(other, point);
    if (away >= nearest) continue;
    index = i;
    stretch = other;
    nearest = away;
  }
  const [start, end] = [wall.points[0], wall.points.at(-1)];
  if (!stretch || !start || !end) return scene;
  const place = outOfOpenings(scene.openings, stretch, closestPoint(stretch, point), (corner) => {
    return isSame(corner, start) || isSame(corner, end);
  });
  if (!place) return scene;
  const first = [...wall.points.slice(0, index + 1), place];
  const second = [place, ...wall.points.slice(index + 1)];
  return replaceWall(scene, wall, [first, second], newId);
}

function outOfOpenings(
  openings: readonly Opening[],
  stretch: Stretch,
  place: Point,
  isEnd: (point: Point) => boolean,
): Point | undefined {
  const { along } = project(stretch, place);
  const choices = openings.flatMap((opening) => {
    const host = hostOf(opening, [stretch]);
    return host && host.start < along && host.end > along ? [opening.from, opening.to] : [];
  });
  return (choices.length === 0 ? [place] : choices)
    .map((choice) => closestPoint(stretch, choice))
    .filter((choice) => !isEnd(choice))
    .sort((a, b) => distanceTo({ a, b: a }, place) - distanceTo({ a: b, b }, place))[0];
}

/**
 * Makes one wall of those that have an end in common, each time it is possible. The first keeps its id
 * and its note.
 */
export function joinWalls<Scene extends Geometry>(scene: Scene, ids: ReadonlySet<string>): Scene {
  const chosen = scene.walls.filter(({ id }) => ids.has(id));
  const placeOf = (wall: Wall) => chosen.findIndex(({ id }) => id === wall.id);
  const joined: Wall[] = [];
  for (const wall of chosen) {
    let current = wall;
    for (let index = 0; index < joined.length; index++) {
      const other = joined[index];
      const points = other && joinPoints(other.points, current.points);
      if (!points) continue;
      current = { ...(placeOf(other) < placeOf(current) ? other : current), points };
      joined.splice(index, 1);
      // With its new end it can reach one of those already seen.
      index = -1;
    }
    joined.push(current);
  }
  if (joined.length === chosen.length) return scene;
  const byId = new Map(joined.map((wall) => [wall.id, wall]));
  const walls = scene.walls.flatMap((wall) =>
    ids.has(wall.id) ? (byId.get(wall.id) ?? []) : wall,
  );
  return { ...scene, walls };
}

function joinPoints(a: readonly Point[], b: readonly Point[]): Point[] | undefined {
  const ends = [a[0], a.at(-1), b[0], b.at(-1)];
  const [startA, endA, startB, endB] = ends;
  if (!startA || !endA || !startB || !endB) return undefined;
  // A closed wall has no end to continue from.
  if (isSame(startA, endA) || isSame(startB, endB)) return undefined;
  if (isSame(endA, startB)) return [...a, ...b.slice(1)];
  if (isSame(endA, endB)) return [...a, ...b.toReversed().slice(1)];
  if (isSame(startA, endB)) return [...b, ...a.slice(1)];
  if (isSame(startA, startB)) return [...b.toReversed(), ...a.slice(1)];
  return undefined;
}
