import type { AmbientLight, Light, Zone } from "@lucerna/schema";
import { daylightSources, type DaylightSource } from "./daylight.ts";
import { EPSILON, type Segment } from "./geometry.ts";
import { countAround, type Obstacles } from "./reach.ts";

// How the work of light and sight is bounded is in docs/decisions/0005-light-and-vision.md.

/**
 * What the light of one scene can cost. The unit is a look at a wall out of reach, about 25 billionths of a
 * second, so this is about half a second.
 */
export const MAX_LIGHT_WORK = 20_000_000;
/** A wall within reach of a source. */
const AROUND = 80;
/** The same for the views of all the creatures together, in walls. */
const MAX_LOOKED_AT = 200_000;
/** Creatures that always look, however many the walls are. */
const MIN_LOOKS = 6;

interface LitScene {
  readonly grid: { readonly size: number };
  readonly lights: readonly Light[];
  readonly zones: readonly Zone[];
  readonly ambientLight: AmbientLight;
}

/**
 * All that lights the scene: its lights, then the daylight that enters. Past `MAX_LIGHT_WORK` the others
 * give no light, so that a scene drawn to be slow cannot stop the server.
 */
export function lightSources(
  obstacles: Obstacles,
  scene: LitScene,
): readonly (Light | DaylightSource)[] {
  return measure(obstacles, scene).sources;
}

/** What the light of the scene would cost with every door open by day, or `Infinity` past the bound. */
export function lightWork(
  obstacles: Obstacles,
  openings: readonly { readonly id: string; readonly segment: Segment }[],
  scene: LitScene,
): number {
  return measure({ ...obstacles, openings }, { ...scene, ambientLight: "day" }).work;
}

/** How many creatures can look at once. The others see nothing. */
export function maxLooks({ segments }: Obstacles): number {
  return Math.max(MIN_LOOKS, Math.floor(MAX_LOOKED_AT / Math.max(1, segments.length)));
}

function measure(obstacles: Obstacles, scene: LitScene) {
  const { lights, zones, grid } = scene;
  const sources: (Light | DaylightSource)[] = [];
  let work = 0;
  const add = (source: Light | DaylightSource): boolean => {
    const radius = (source.bright + source.dim) * grid.size + EPSILON;
    work += obstacles.segments.length + AROUND * countAround(obstacles, source.position, radius);
    if (work > MAX_LIGHT_WORK) return false;
    sources.push(source);
    return true;
  };
  if (!lights.every(add)) return { sources, work: Infinity };
  /** Each place of an opening asks twice whether it is indoors. */
  const asked = 2 * zones.reduce((sum, { polygon }) => sum + polygon.length, 0);
  for (const source of daylightSources(obstacles, scene)) {
    work += asked;
    if (work > MAX_LIGHT_WORK || (source && !add(source))) return { sources, work: Infinity };
  }
  return { sources, work };
}
