import type { Opening, Point, Wall } from "@lucerna/schema";
import {
  clampToImage,
  cleanPoints,
  closestPoint,
  distanceTo,
  isSame,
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

/**
 * Moves a corner with every wall that has a point there. A wall left without length goes away. While
 * dragging, always start from the scene before the drag: otherwise what shrinks does not grow back.
 */
export function moveCorner<Scene extends Geometry>(scene: Scene, from: Point, to: Point): Scene {
  const target = clampToImage(to, scene.image);
  if (isSame(from, target)) return scene;
  return movePoints(scene, (point) => (isSame(point, from) ? target : point));
}

/**
 * Moves whole elements by the same distance, as far as all of them stay inside the image. Walls take
 * their openings along; an opening chosen without its wall slides along it. With `stretch`, the other walls
 * joined to those that move follow with that corner, otherwise they come apart.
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
  const keys = new Set(stretch ? corners.map(String) : []);
  let moved = scene;
  if (walls.length > 0) {
    moved = movePoints(scene, (point, wall) =>
      ids.has(wall.id) || keys.has(String(point)) ? move(point) : point,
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
