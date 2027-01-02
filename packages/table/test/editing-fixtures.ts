import { type Opening, type Point, type Scene, type Wall } from "@lucerna/schema";
import {
  addRoom,
  addWall,
  deleteElements,
  deleteSegment,
  insertOpening,
  joinWalls,
  moveCorner,
  moveElements,
  resizeOpening,
  slideOpening,
  splitWall,
} from "../src/index.ts";
import { find, tableState } from "./fixtures.ts";
import type { Random } from "./random-commands.ts";

/** A scene of 800 × 600 pixels with squares of 50 and nothing on it. */
export function emptyScene(): Scene {
  const scene = structuredClone(find(tableState().scenes, "s3"));
  return { ...scene, grid: { size: 50, offsetX: 0, offsetY: 0 }, effects: [] };
}

export const wall = (id: string, ...points: Point[]): Wall => ({ id, points });
export const door = (id: string, from: Point, to: Point): Opening => ({ id, type: "door", state: "closed", from, to }); // prettier-ignore

export const sides = (walls: readonly Wall[]): [Point, Point][] =>
  walls.flatMap(({ points }) => points.slice(1).map((b, i): [Point, Point] => [points[i] ?? b, b]));

/** One random action of the editor. Some do nothing. */
export function randomEdit(scene: Scene, random: Random, newId: () => string): Scene {
  const { next, chance, pick } = random;
  const at = (side: number) => (chance(0.7) ? Math.round((next() * side) / 50) * 50 : next() * side * 1.1 - side * 0.05); // prettier-ignore
  const point = (): Point => [at(800), at(600)];
  const corners = scene.walls.flatMap(({ points }) => points);
  const corner = (): Point => pick<Point>(corners, [0, 0]);
  const anyWall = pick<Wall>(scene.walls, { id: "none", points: [[0, 0], [1, 1]] }); // prettier-ignore
  const onWall = () => {
    const [a, b]: [Point, Point] = pick(sides([anyWall]), [[0, 0], [1, 1]]); // prettier-ignore
    const t = next();
    return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] as Point;
  };
  const opening = pick(scene.openings, door("none", [0, 0], [1, 1])).id;
  const all = [...scene.walls, ...scene.openings, ...scene.lights, ...scene.zones];
  const some = (share: number) => new Set(all.filter(() => chance(share)).map(({ id }) => id));
  const kind = pick([{ type: "door", state: "closed" }, { type: "secret_door", state: "closed" }, { type: "window" }] as const, { type: "window" }); // prettier-ignore

  const actions: (() => Scene)[] = [
    () => addRoom(scene, chance(0.5) ? corner() : point(), point(), newId),
    () => addWall(scene, [chance(0.5) ? corner() : point(), point(), point()], newId()),
    () => moveCorner(scene, corner(), chance(0.3) ? corner() : point()),
    () =>
      moveElements(scene, some(0.3), [next() * 200 - 100, next() * 200 - 100], {
        stretch: chance(0.5),
      }),
    () => splitWall(scene, anyWall.id, onWall(), newId),
    () => deleteElements(scene, some(0.05)),
    () => deleteSegment(scene, anyWall.id, Math.floor(next() * anyWall.points.length), newId),
    () => joinWalls(scene, some(0.5)),
    () => slideOpening(scene, opening, onWall()),
    () => resizeOpening(scene, opening, chance(0.5) ? "from" : "to", onWall()),
    () => ({ ...scene, lights: [...scene.lights, { id: newId(), position: [next() * 800, next() * 600], bright: 4, dim: 4, color: "#ffb066" }] }), // prettier-ignore
    () => ({ ...scene, zones: [...scene.zones, { id: newId(), type: "indoor", polygon: [[0, 0], [next() * 800 + 0.1, 0], [9, next() * 600 + 0.1]] }] }), // prettier-ignore
    () => ({ ...scene, ambientLight: pick(["day", "twilight", "night"], "day") }),
    () => scene.openings.some(({ type }) => type === "secret_door") ? { ...scene, openings: scene.openings.map((item) => item.type === "secret_door" ? { ...item, type: "door" } : item) } : scene, // prettier-ignore
  ];
  const insert = () => {
    const width = pick([50, 40, 100, 3], 50);
    const result = insertOpening(scene, onWall(), { opening: { id: newId(), ...kind }, width, reach: 5 }); // prettier-ignore
    return result.ok ? result.scene : scene;
  };
  return chance(0.3) ? insert() : pick(actions, () => scene)();
}
