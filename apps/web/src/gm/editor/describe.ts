import type { Point } from "@lucerna/engine";
import type { Scene, Wall } from "@lucerna/schema";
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
