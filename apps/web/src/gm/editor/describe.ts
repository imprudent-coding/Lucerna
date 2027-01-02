import { distance, type Point } from "@lucerna/engine";
import type { Opening, Scene, Wall } from "@lucerna/schema";
import type { Snapped } from "@lucerna/table";
import type { TFunction } from "i18next";
import { lengthOf } from "./find.ts";

const round = (value: number) => Math.round(value * 10) / 10;

export const describeLength = (t: TFunction, pixels: number, { grid }: Pick<Scene, "grid">) =>
  t("gm.editor.squares", { count: round(pixels / grid.size) });

/** In squares from the top left corner of the grid. */
export const describePoint = (t: TFunction, [x, y]: Point, { grid }: Pick<Scene, "grid">) =>
  t("gm.editor.point", {
    x: round((x - grid.offsetX) / grid.size),
    y: round((y - grid.offsetY) / grid.size),
  });

/** A place of the cursor, and what it is on. */
export function describeAim(t: TFunction, { point, to }: Snapped, scene: Scene): string {
  const place = describePoint(t, point, scene);
  return to === "corner" || to === "wall" ? `${place}. ${t(`gm.editor.on.${to}`)}` : place;
}

export function describeWall(t: TFunction, { id, points }: Wall, scene: Scene): string {
  const first: Point = points[0] ?? [0, 0];
  const last: Point = points.at(-1) ?? first;
  return t("gm.editor.wall", {
    number: scene.walls.findIndex((wall) => wall.id === id) + 1,
    total: scene.walls.length,
    corners: points.length,
    length: describeLength(t, lengthOf(points), scene),
    from: describePoint(t, first, scene),
    to: describePoint(t, last, scene),
  });
}

/** What it is, with the state of a door. */
export const nameOfOpening = (t: TFunction, opening: Opening) =>
  opening.type === "door"
    ? t(`gm.openings.${opening.state}`)
    : t(`gm.openings.type.${opening.type}`);

export const describeOpening = (t: TFunction, opening: Opening, scene: Scene): string =>
  t("gm.openings.described", {
    name: nameOfOpening(t, opening),
    length: describeLength(t, distance(opening.from, opening.to), scene),
    from: describePoint(t, opening.from, scene),
    to: describePoint(t, opening.to, scene),
  });

/** One element in full, or how many of each. */
export function describeElements(t: TFunction, ids: ReadonlySet<string>, scene: Scene): string {
  const walls = scene.walls.filter(({ id }) => ids.has(id));
  const openings = scene.openings.filter(({ id }) => ids.has(id));
  const [wall] = walls;
  const [opening] = openings;
  if (walls.length + openings.length === 1) {
    if (wall) return describeWall(t, wall, scene);
    if (opening) return describeOpening(t, opening, scene);
  }
  return countElements(t, walls.length, openings.length);
}

export function countElements(t: TFunction, walls: number, openings: number): string {
  if (openings === 0) return t("gm.editor.select.selected", { count: walls });
  const others = t("gm.editor.select.selectedOpenings", { count: openings });
  return walls === 0 ? others : `${t("gm.editor.select.selected", { count: walls })}, ${others}`;
}
