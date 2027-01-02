import { distance, firstCorner, type Point } from "@lucerna/engine";
import type { Light, Opening, Scene, Wall, Zone } from "@lucerna/schema";
import type { SceneEdit, Snapped } from "@lucerna/table";
import type { TFunction } from "i18next";
import { lengthOf } from "./find.ts";

const round = (value: number) => Math.round(value * 10) / 10;

export const describeLength = (t: TFunction, pixels: number, { grid }: Pick<Scene, "grid">) =>
  t("gm.editor.squares", { count: round(pixels / grid.size) });

/** In squares from the top left corner of the first one, which is also where the columns start. */
export function describePoint(t: TFunction, [x, y]: Point, { grid }: Pick<Scene, "grid">): string {
  const [left, top] = firstCorner(grid);
  // Without the sum, a little before the corner it would be "-0".
  return t("gm.editor.point", {
    x: round((x - left) / grid.size) + 0,
    y: round((y - top) / grid.size) + 0,
  });
}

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

export const describeLight = (t: TFunction, light: Light, scene: Scene): string =>
  t("gm.editor.lights.described", {
    bright: describeLength(t, light.bright * scene.grid.size, scene),
    dim: round(light.dim),
    place: describePoint(t, light.position, scene),
  });

export const describeZone = (t: TFunction, { polygon }: Zone, scene: Scene): string =>
  t("gm.editor.zones.described", {
    corners: polygon.length,
    from: describePoint(t, polygon[0] ?? [0, 0], scene),
  });

/** One element in full, or how many of each. */
export function describeElements(t: TFunction, ids: ReadonlySet<string>, scene: Scene): string {
  const chosen = ({ id }: { id: string }) => ids.has(id);
  const parts = [
    ...scene.walls.filter(chosen).map((wall) => () => describeWall(t, wall, scene)),
    ...scene.openings.filter(chosen).map((opening) => () => describeOpening(t, opening, scene)),
    ...scene.lights.filter(chosen).map((light) => () => describeLight(t, light, scene)),
    ...scene.zones.filter(chosen).map((zone) => () => describeZone(t, zone, scene)),
  ];
  const [first] = parts;
  return first && parts.length === 1 ? first() : countElements(t, ids, scene);
}

export function countElements(
  t: TFunction,
  ids: ReadonlySet<string>,
  scene: Pick<Scene, "walls" | "openings" | "lights" | "zones">,
): string {
  const count = (list: readonly { id: string }[]) => list.filter(({ id }) => ids.has(id)).length;
  const { walls, openings, lights, zones } = scene;
  const counts = [
    { key: "gm.editor.select.selected", count: count(walls) },
    { key: "gm.editor.select.selectedOpenings", count: count(openings) },
    { key: "gm.editor.select.selectedLights", count: count(lights) },
    { key: "gm.editor.select.selectedZones", count: count(zones) },
  ] as const;
  const parts = counts.flatMap(({ key, count }) => (count > 0 ? t(key, { count }) : []));
  return parts.length > 0 ? parts.join(", ") : t("gm.editor.select.nothing");
}

/**
 * What an edit changes of what the players can see without any other sign: the doors that it opens, closes,
 * reveals or hides, and the light outdoors. `scene` is as it was before. Empty if there is nothing.
 */
export function describeSeen(t: TFunction, { put, ambientLight }: SceneEdit, scene: Scene): string {
  const before = new Map(scene.openings.map((opening) => [opening.id, opening]));
  const changed = put.flatMap(({ kind, element }) => {
    const last = kind === "opening" && before.get(element.id);
    return last && nameOfOpening(t, last) !== nameOfOpening(t, element) ? [element] : [];
  });
  const counts = new Map<string, number>();
  for (const opening of changed) {
    const name = nameOfOpening(t, opening);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const [only] = changed;
  const parts =
    only && changed.length === 1
      ? [describeOpening(t, only, scene)]
      : [...counts].map(([name, count]) => t("gm.openings.several", { name, count }));
  if (ambientLight) {
    parts.push(t("gm.ambientLight.choose", { name: t(`gm.ambientLight.${ambientLight.after}`) }));
  }
  return parts.join(". ");
}
