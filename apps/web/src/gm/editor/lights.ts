import { DEFAULT_TORCH, distance } from "@lucerna/engine";
import { MAX_LIGHT_RADIUS, type Light, type Point, type Scene } from "@lucerna/schema";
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

/**
 * Where a light goes. Only the middle of the squares attracts: the lines of the grid are often walls, and
 * a light on a wall reaches nothing. Near a wall it stays on the side where the pointer is.
 */
export function aimLight(
  scene: Pick<Scene, "image" | "grid" | "walls">,
  from: readonly [number, number],
  { scale, isSnapping }: { scale: number; isSnapping: boolean },
  moving?: ReadonlySet<string>,
): Snapped {
  const { size, offsetX, offsetY } = scene.grid;
  const middle = (value: number, offset: number) =>
    offset + (Math.floor((value - offset) / size) + 0.5) * size;
  let point = clampToImage([...from], scene.image);
  const center: Point = [middle(point[0], offsetX), middle(point[1], offsetY)];
  const reach = Math.min(SNAP.page / scale, SNAP.squares * size);
  const isOnCenter =
    isSnapping && !hasProvisionalGrid(scene) && distance(center, point) <= reach &&
    distance(center, clampToImage(center, scene.image)) === 0; // prettier-ignore
  if (isOnCenter) point = center;

  const margin = isSnapping ? Math.max(2, OFF_WALL * size) : 1;
  const walls = moving ? scene.walls.filter(({ id }) => !moving.has(id)) : scene.walls;
  // Away from one wall it can come near another one, as in a corner.
  for (let turn = 0; turn < 4; turn++) {
    const spot = findSpot({ walls }, point, margin * 0.999);
    if (!spot) break;
    const points = walls.find(({ id }) => id === spot.wallId)?.points ?? [];
    const [a, b] = [points[spot.index], points[spot.index + 1]];
    if (!a || !b) break;
    const away = distance(spot.point, point);
    const length = distance(a, b);
    const [x, y] =
      away > 1e-6
        ? [(point[0] - spot.point[0]) / away, (point[1] - spot.point[1]) / away]
        : [(b[1] - a[1]) / length, (a[0] - b[0]) / length];
    point = clampToImage([spot.point[0] + x * margin, spot.point[1] + y * margin], scene.image);
  }
  return { point, to: isOnCenter && distance(point, center) === 0 ? "half" : null };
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

/** Copies of the lights, one square away. */
export function duplicateLights(
  scene: Scene,
  ids: ReadonlySet<string>,
  newId: () => string,
): { scene: Scene; added: ReadonlySet<string> } {
  const { size } = scene.grid;
  const copies = scene.lights.filter(({ id }) => ids.has(id)).map((light): Light => {
    const [x, y] = light.position;
    const to = x + size <= scene.image.width ? x + size : x - size;
    return { ...light, id: newId(), position: clampToImage([to, y], scene.image) };
  }); // prettier-ignore
  const added = new Set(copies.map(({ id }) => id));
  return { scene: { ...scene, lights: [...scene.lights, ...copies] }, added };
}
