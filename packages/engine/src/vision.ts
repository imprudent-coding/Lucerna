import type { AmbientLight, Light, Opening, Scene, VttScene, Zone } from "@lucerna/schema";
import type { DaylightSource } from "./daylight.ts";
import { distance, EPSILON, pointInPolygon, segment, type Point } from "./geometry.ts";
import { lightSources, measureLight } from "./light-work.ts";
import { cutOpenings } from "./openings.ts";
import { reachArea, reaches, reachFrom, type Obstacles, type Reach } from "./reach.ts";

export type { Obstacles, Reach } from "./reach.ts";

export type LightLevel = "darkness" | "dim" | "bright";

/** What one source lights. Polygons are in pixels, closed implicitly, and empty if it is nothing. */
export interface LitArea {
  readonly light: Light | DaylightSource;
  readonly bright: readonly Point[];
  /** Up to the end of the dim light, so it includes `bright`. */
  readonly lit: readonly Point[];
  readonly reach: Reach;
}

export interface Lighting {
  readonly ambientLight: AmbientLight;
  readonly zones: readonly Zone[];
  readonly gridSize: number;
  /** The lights of the scene, then the daylight that enters from the openings. */
  readonly lights: readonly LitArea[];
}

export interface Creature {
  readonly id: string;
  /** Center of the token, in pixels. */
  readonly position: Point;
  /** Range in squares; 0 if the creature has no darkvision. */
  readonly darkvision: number;
  /** False for a blinded or unconscious creature: it sees only its own token. */
  readonly contributes: boolean;
}

/**
 * What one creature has in front of it, whatever the light. Polygons are in pixels, closed
 * implicitly, and empty if there is nothing. The creature sees the part of `sight` that is lit,
 * and all of `darkvision`.
 */
export interface CreatureView {
  readonly creature: Creature;
  readonly sight: readonly Point[];
  /** The part of `sight` within the range of darkvision. */
  readonly darkvision: readonly Point[];
  readonly gridSize: number;
  readonly reach: Reach;
}

/** How a visible point looks. */
export interface PointView {
  /** Darkvision already counted. "darkness" only for the creature's own token. */
  readonly level: LightLevel;
  /** In darkness and seen through darkvision, so drawn in gray. */
  readonly gray: boolean;
}

const LEVELS = ["darkness", "dim", "bright"] as const;
const AMBIENT = { day: "bright", twilight: "dim", night: "darkness" } as const;
/** The obstacles of a scene change a little with its doors, and for the players. */
const ACCEPTED_PART = 0.8;
/** How far behind a source of daylight what hides the outside is, in pixels. */
const BEHIND = 0.01;
const THROUGH_DARKVISION = { darkness: "dim", dim: "bright", bright: "bright" } as const;

/** What light and sight cost for a scene, whatever its doors and the time of day. */
export interface SceneWork {
  /** Beyond it, some lights, openings or creatures can be left out: see `lightSources`. */
  readonly isTooMuch: boolean;
  /** How many creatures can look at once. */
  readonly looks: number;
  /** The lights, and the places from which daylight enters. */
  readonly sources: number;
}

export function measureScene(
  scene: Pick<Scene, "image" | "walls" | "openings" | "grid" | "lights" | "zones" | "ambientLight">,
): SceneWork {
  const openings = scene.openings.map((opening) => ({ ...opening, type: "window" }) as const);
  const { work, ...others } = measureLight(prepareObstacles({ ...scene, openings }), scene);
  return { ...others, isTooMuch: work > ACCEPTED_PART };
}

/** To do again only when walls or openings change. */
export function prepareObstacles(scene: Pick<VttScene, "image" | "walls" | "openings">): Obstacles {
  const { width, height } = scene.image;
  const cut = cutOpenings(scene.walls, scene.openings);
  const segments = [...cut.walls];
  const openings = cut.openings.filter(({ segment }, i) => {
    const opening = scene.openings[i];
    if (opening === undefined || !blocksSight(opening)) return true;
    segments.push(segment);
    return false;
  });
  const vertices = new Map<string, Point>();
  for (const { ax, ay, bx, by } of segments) {
    vertices.set(`${ax},${ay}`, [ax, ay]);
    vertices.set(`${bx},${by}`, [bx, by]);
  }
  return { segments, vertices: [...vertices.values()], openings, work: cut.work, width, height };
}

/** To do again only when the obstacles, the lights, the grid, the zones or the ambient change. */
export function lightScene(
  obstacles: Obstacles,
  scene: Pick<Scene, "grid" | "lights" | "zones" | "ambientLight">,
): Lighting {
  const { ambientLight, zones, grid } = scene;
  const lights = lightSources(obstacles, scene).map((light) =>
    lightFrom(obstacles, light, grid.size),
  );
  return { ambientLight, zones, gridSize: grid.size, lights };
}

/** One of the lights of `lightScene`, to compute again only what changed. */
export function lightFrom(
  obstacles: Obstacles,
  light: Light | DaylightSource,
  gridSize: number,
): LitArea {
  const bright = light.bright * gridSize;
  const lit = (light.bright + light.dim) * gridSize;
  const around = "inwards" in light ? hideOutside(obstacles, light, lit) : obstacles;
  const reach = reachFrom(around, light.position, lit + EPSILON);
  return { light, bright: reachArea(reach, bright), lit: reachArea(reach, lit), reach };
}

/** Adds a wall just behind the source, longer than its light. */
function hideOutside(obstacles: Obstacles, source: DaylightSource, radius: number): Obstacles {
  const [nx, ny] = source.inwards;
  const x = source.position[0] - BEHIND * nx;
  const y = source.position[1] - BEHIND * ny;
  const length = 2 * radius;
  const behind = segment([x - length * ny, y + length * nx], [x + length * ny, y - length * nx]);
  return { ...obstacles, segments: [...obstacles.segments, behind] };
}

/** To do again when this creature moves or the obstacles change. It does not depend on lights. */
export function lookFrom(obstacles: Obstacles, creature: Creature, gridSize: number): CreatureView {
  const reach = reachFrom(obstacles, creature.position);
  const { contributes, darkvision } = creature;
  return {
    creature,
    sight: contributes ? reachArea(reach) : [],
    darkvision: contributes ? reachArea(reach, darkvision * gridSize) : [],
    gridSize,
    reach,
  };
}

/** The light that falls on a point, whoever looks at it. */
export function lightLevelAt(lighting: Lighting, point: Point): LightLevel {
  const { ambientLight, zones, gridSize, lights } = lighting;
  const isIndoors = zones.some(({ polygon }) => pointInPolygon(point, polygon));
  let level: LightLevel = isIndoors ? "darkness" : AMBIENT[ambientLight];
  for (const { light, reach } of lights) {
    if (level === "bright") break;
    const d = distance(light.position, point);
    const isBright = isWithin(d, light.bright * gridSize);
    if (!isBright && (level === "dim" || !isWithin(d, (light.bright + light.dim) * gridSize))) {
      continue;
    }
    if (reaches(reach, point)) level = isBright ? "bright" : "dim";
  }
  return level;
}

/**
 * How a point looks to one or more creatures together, or null if none of them sees it. Pass the
 * whole party for the party view, or one creature for its own.
 */
export function viewPoint(
  views: readonly CreatureView[],
  lighting: Lighting,
  point: Point,
): PointView | null {
  const light = lightLevelAt(lighting, point);
  let best: PointView | null = null;
  for (const view of views) {
    const seen = viewFromOne(view, light, point);
    if (seen === null) continue;
    if (best === null || LEVELS.indexOf(seen.level) > LEVELS.indexOf(best.level)) best = seen;
  }
  return best;
}

function viewFromOne(view: CreatureView, light: LightLevel, point: Point): PointView | null {
  const { creature, gridSize, reach } = view;
  const d = distance(creature.position, point);
  const isOwnToken = d <= EPSILON;
  if (creature.contributes && (isOwnToken || reaches(reach, point))) {
    if (isWithin(d, creature.darkvision * gridSize)) {
      return { level: THROUGH_DARKVISION[light], gray: light === "darkness" };
    }
    if (light !== "darkness") return { level: light, gray: false };
  }
  return isOwnToken ? { level: light, gray: false } : null;
}

/** A radius of 0 reaches nothing, not even its center. */
function isWithin(d: number, radius: number): boolean {
  return radius > 0 && d <= radius + EPSILON;
}

function blocksSight(opening: Opening): boolean {
  switch (opening.type) {
    case "door":
      return opening.state === "closed";
    case "secret_door":
      return true;
    case "window":
      return false;
  }
}
