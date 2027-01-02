import { DEFAULT_TORCH, distance, segment, segmentIntersection } from "@lucerna/engine";
import {
  isInsideImage,
  MAX_LIGHT_RADIUS,
  type Light,
  type Point,
  type Scene,
  type Wall,
} from "@lucerna/schema";
import { clampToImage, hasProvisionalGrid, type Snapped } from "@lucerna/table";
import { findSpot } from "./find.ts";

export type LightLook = Pick<Light, "bright" | "dim" | "color">;
/** The edge of the bright light, or the one of the dim light around it. */
export type LightCircle = "bright" | "dim";

export const LIGHT_COLORS = {
  flame: "#ff9a3c",
  warm: "#ffd08a",
  white: "#ffffff",
  cold: "#8fc4ff",
  green: "#7fe08f",
  violet: "#b98cff",
} as const;
export type LightColor = keyof typeof LIGHT_COLORS;
export const LIGHT_COLOR_NAMES = Object.keys(LIGHT_COLORS) as LightColor[];

/** Radii of the 2014 rules, in squares of 5 feet. The lantern is the hooded one, the magic the cantrip. */
export const LIGHT_PRESETS = {
  candle: { bright: 1, dim: 1, color: LIGHT_COLORS.flame },
  torch: { ...DEFAULT_TORCH, color: LIGHT_COLORS.flame },
  lantern: { bright: 6, dim: 6, color: LIGHT_COLORS.warm },
  magic: { bright: 4, dim: 4, color: LIGHT_COLORS.cold },
} as const satisfies Record<string, LightLook>;
export type LightPreset = keyof typeof LIGHT_PRESETS;
export const LIGHT_PRESET_NAMES = Object.keys(LIGHT_PRESETS) as LightPreset[];

export const isSameLook = (a: LightLook, b: LightLook): boolean =>
  a.bright === b.bright && a.dim === b.dim && a.color.toLowerCase() === b.color.toLowerCase();

/** The one after that of these lights, or the first. */
export function nextPreset(looks: readonly LightLook[]): LightPreset {
  const index = LIGHT_PRESET_NAMES.findIndex((name) =>
    looks.every((look) => isSameLook(look, LIGHT_PRESETS[name])),
  );
  return LIGHT_PRESET_NAMES[(index + 1) % LIGHT_PRESET_NAMES.length] ?? "torch";
}

/** How far the middle of a square attracts, in pixels of the page and in squares. */
const SNAP = { page: 14, squares: 0.3 };
/** In squares: a torch on a wall lights the room on its side. */
const OFF_WALL = 0.1;

/** In pixels of the image: nearer to a wall than this, a light counts as on it. */
const ON_WALL = 1;
const TURNS = Array.from({ length: 16 }, (_, index) => (index / 16) * 2 * Math.PI);

type Place = Pick<Scene, "image" | "grid" | "walls">;

const marginOf = ({ grid }: Place, isSnapping: boolean) =>
  isSnapping ? Math.max(2, OFF_WALL * grid.size) : ON_WALL;

/** Whether a wall passes between two points, or touches one of them. */
const isApart = (walls: readonly Wall[], a: Point, b: Point): boolean =>
  walls.some(
    ({ points }) =>
    points.slice(1).some((end, index) => segmentIntersection(segment(a, b), segment(points[index] ?? end, end))), // prettier-ignore
  );

/**
 * The place for a light nearest to a point: on the map, as far as `margin` from every wall, and on the
 * same side of them. Every light that is put or moved goes through here, as on a wall it reaches nothing.
 */
function offWalls({ image, walls }: Place, from: Point, margin: number): Point {
  const start = clampToImage(from, image);
  const clearOf = (point: Point) => {
    const spot = findSpot({ walls }, point, margin);
    return spot ? distance(spot.point, point) : margin;
  };
  const isClear = (point: Point) => clearOf(point) >= margin * 0.999;
  if (isClear(start)) return start;

  // Straight away from the wall, and then from another one, as in a corner.
  let pushed = start;
  for (let turn = 0; turn < 4; turn++) {
    const spot = findSpot({ walls }, pushed, margin * 0.999);
    const away = spot ? distance(spot.point, pushed) : 0;
    if (!spot || away < 1e-6) break;
    const by = margin / away;
    pushed = [
      spot.point[0] + (pushed[0] - spot.point[0]) * by,
      spot.point[1] + (pushed[1] - spot.point[1]) * by,
    ];
  }
  const around = [1, 1.5, 2, 3, 5].flatMap((times) =>
    TURNS.map((turn): Point => {
      const r = times * margin;
      return [start[0] + r * Math.cos(turn), start[1] + r * Math.sin(turn)];
    }),
  );
  const places = [pushed, ...around].filter((point) => isInsideImage(point, image));
  const hasSide = clearOf(start) > 1e-6;
  const isOnSide = (point: Point) => !hasSide || !isApart(walls, start, point);
  const good = places.filter(isClear);
  return (
    good.find(isOnSide) ??
    good[0] ??
    places.reduce((best, point) => (clearOf(point) > clearOf(best) ? point : best), start)
  );
}

/**
 * Where a light goes. Only the middle of the squares attracts, as the lines of the grid are often walls,
 * and only on the side of the walls where the pointer is.
 */
export function aimLight(
  scene: Place,
  from: readonly [number, number],
  { scale, isSnapping }: { scale: number; isSnapping: boolean },
  moving?: ReadonlySet<string>,
): Snapped {
  const { size, offsetX, offsetY } = scene.grid;
  const middle = (value: number, offset: number) =>
    offset + (Math.floor((value - offset) / size) + 0.5) * size;
  const walls = moving ? scene.walls.filter(({ id }) => !moving.has(id)) : scene.walls;
  const margin = marginOf(scene, isSnapping);
  const point = clampToImage([...from], scene.image);
  const center: Point = [middle(point[0], offsetX), middle(point[1], offsetY)];
  const reach = Math.min(SNAP.page / scale, SNAP.squares * size);
  const isOnCenter =
    isSnapping &&
    !hasProvisionalGrid(scene) &&
    distance(center, point) <= reach &&
    isInsideImage(center, scene.image) &&
    !findSpot({ walls }, center, margin * 0.999) &&
    !isApart(walls, point, center);
  if (isOnCenter) return { point: center, to: "half" };
  return { point: offWalls({ ...scene, walls }, point, margin), to: null };
}

/** The scene with these lights off the walls, after they were moved with others or copied. */
export function keepOffWalls(scene: Scene, ids: ReadonlySet<string>, isSnapping: boolean): Scene {
  return changeLights(scene, ids, (light) =>
    findSpot(scene, light.position, ON_WALL * 0.999)
      ? { ...light, position: offWalls(scene, light.position, marginOf(scene, isSnapping)) }
      : light,
  );
}

/** The scene with some lights changed, or the same one. */
export function changeLights(
  scene: Scene,
  ids: ReadonlySet<string>,
  change: (light: Light) => Light,
): Scene {
  const lights = scene.lights.map((light) => (ids.has(light.id) ? change(light) : light));
  return lights.every((light, index) => light === scene.lights[index])
    ? scene
    : { ...scene, lights };
}

export const withLook =
  (look: Partial<LightLook>) =>
  (light: Light): Light => {
    const next = { ...light, ...look };
    return isSameLook(light, next) ? light : next;
  };

const round = (value: number) => Math.round(value * 100) / 100;

/** Moves one circle. The other stays, unless this one meets it. Radii are in squares, from the light. */
export function withCircle(light: Light, circle: LightCircle, radius: number): Light {
  const r = Math.min(MAX_LIGHT_RADIUS, Math.max(0, radius));
  const edge = light.bright + light.dim;
  const bright = circle === "bright" ? r : Math.min(light.bright, r);
  const outer = circle === "bright" ? Math.max(edge, r) : r;
  return withLook({ bright: round(bright), dim: round(outer - bright) })(light);
}

export const radiusOf = (
  { bright, dim }: Pick<Light, "bright" | "dim">,
  circle: LightCircle,
): number => (circle === "bright" ? bright : bright + dim);

/** Where a circle has its handle: on the right of the light, or where there is map. */
export function circleHandle(
  light: Pick<Light, "position" | "bright" | "dim">,
  circle: LightCircle,
  { grid, image }: Pick<Scene, "grid" | "image">,
): Point {
  const [x, y] = light.position;
  const r = radiusOf(light, circle) * grid.size;
  const places: Point[] = [[x + r, y], [x - r, y], [x, y + r], [x, y - r]]; // prettier-ignore
  const isOnMap = ([px, py]: Point) =>
    px >= 0 && py >= 0 && px <= image.width && py <= image.height;
  return places.find(isOnMap) ?? [x + r, y];
}

/** Copies are not nearer than this to another light, in squares. */
const APART = 0.5;
/** The places around, in squares, the nearest first and to the right before the others. */
const STEPS = Array.from({ length: 21 * 21 }, (_, index): Point => [
  (index % 21) - 10,
  Math.floor(index / 21) - 10,
]) // prettier-ignore
  .filter(([x, y]) => x !== 0 || y !== 0)
  .sort(([ax, ay], [bx, by]) => Math.hypot(ax, ay) - Math.hypot(bx, by) || bx - ax || by - ay);

/** Copies of the lights, one square away or where there is room. Together if they can, as they were. */
export function duplicateLights(
  scene: Scene,
  ids: ReadonlySet<string>,
  newId: () => string,
): { scene: Scene; added: ReadonlySet<string> } {
  const { size } = scene.grid;
  const margin = marginOf(scene, true);
  const copyAll = (lights: readonly Light[], others: readonly Light[]): Light[] | null => {
    for (const [dx, dy] of STEPS) {
      const moved = lights.map(({ position: [x, y] }): Point => [x + dx * size, y + dy * size]);
      if (!moved.every((point) => isInsideImage(point, scene.image))) continue;
      const places = moved.map((point) => offWalls(scene, point, margin));
      const isFree = places.every((place) =>
        others.every(({ position }) => distance(position, place) >= APART * size),
      );
      if (!isFree) continue;
      return lights.map((light, index) => ({ ...light, id: newId(), position: places[index] ?? light.position })); // prettier-ignore
    }
    return null;
  };
  const chosen = scene.lights.filter(({ id }) => ids.has(id));
  const copies = copyAll(chosen, scene.lights) ?? [];
  if (copies.length === 0) {
    for (const light of chosen) copies.push(...(copyAll([light], [...scene.lights, ...copies]) ?? [])); // prettier-ignore
  }
  const added = new Set(copies.map(({ id }) => id));
  return { scene: { ...scene, lights: [...scene.lights, ...copies] }, added };
}
