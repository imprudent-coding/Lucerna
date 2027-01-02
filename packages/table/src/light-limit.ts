import { hasTooMuchLight } from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import { refuseBecause } from "./refusal.ts";

/**
 * Refuses a scene whose light would take too long. One already stored like that still opens, and every change
 * that adds nothing to it is accepted.
 */
export function checkLight(before: readonly Scene[], after: readonly Scene[]): void {
  const old = new Map(before.map((scene) => [scene.id, scene]));
  for (const scene of after) {
    const previous = old.get(scene.id);
    if (previous && hasSameLight(previous, scene)) continue;
    if (!hasTooMuchLight(scene)) continue;
    if (previous && sizeOf(scene) <= sizeOf(previous) && hasTooMuchLight(previous)) continue;
    throw refuseBecause("too_much_light");
  }
}

/** Whatever its doors and the time of day. */
const hasSameLight = (a: Scene, b: Scene) =>
  a.walls === b.walls &&
  a.lights === b.lights &&
  a.zones === b.zones &&
  a.image === b.image &&
  a.grid === b.grid &&
  a.openings.length === b.openings.length &&
  a.openings.every(({ from, to }, i) => from === b.openings[i]?.from && to === b.openings[i].to);

const sizeOf = ({ walls, openings, lights, zones }: Scene): number =>
  walls.reduce((sum, { points }) => sum + points.length, 0) +
  zones.reduce((sum, { polygon }) => sum + polygon.length, 0) +
  openings.length +
  lights.length;
