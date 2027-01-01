import type { Point } from "@lucerna/schema";
import type { Random } from "./random.ts";

export interface RockOptions {
  center: Point;
  halfWidth: number;
  halfHeight: number;
  segments: number;
  /** Width of the passage left open in the middle of the left side. 0 gives a closed outline. */
  mouth: number;
}

/** An outline never gets closer to the center than this fraction of the rectangle around it. */
export const ROCK_MIN_SCALE = 0.59;

const MIN_STEP = 4;

/**
 * An irregular outline inside a rectangle, in pixels. The points are those of the rectangle, each
 * pulled towards the center, so the outline cannot cross itself. It uses only arithmetic and
 * square roots: the last digits of sines, cosines and powers depend on the platform.
 */
export function createRock(options: RockOptions, random: Random): Point[] {
  const { center, halfWidth, halfHeight, segments, mouth } = options;
  const perimeter = 4 * (halfWidth + halfHeight);
  const step = (perimeter - mouth) / segments;
  if (step < MIN_STEP) {
    const most = Math.floor((perimeter - mouth) / MIN_STEP);
    throw new RangeError(
      `${segments} segments do not fit in a rock outline that holds ${most}: use a larger map or fewer wall segments`,
    );
  }

  const coarse = cyclicNoise(random, Math.min(12, segments));
  const fine = cyclicNoise(random, Math.min(40, segments));
  const points: Point[] = [];
  for (let i = 0; i <= segments; i++) {
    const [first] = points;
    if (i === segments && mouth === 0 && first !== undefined) {
      points.push(first);
      break;
    }
    const along = mouth / 2 + i * step;
    const [x, y] = onRectangle(along, halfWidth, halfHeight);
    const t = along / perimeter;
    const noise = 0.5 * coarse(t) + 0.3 * fine(t) + 0.2 * random.next();
    const u = x / halfWidth;
    const v = y / halfHeight;
    const roundness = 0.5 + 0.5 / Math.sqrt(u * u + v * v);
    const scale = roundness * (1 - 0.3 * noise);
    points.push([roundToTenth(center[0] + scale * x), roundToTenth(center[1] + scale * y)]);
  }
  return points;
}

/** The point at a distance along a rectangle centered on 0, clockwise from the middle left. */
function onRectangle(along: number, halfWidth: number, halfHeight: number): Point {
  const top = halfHeight;
  const right = top + 2 * halfWidth;
  const bottom = right + 2 * halfHeight;
  const left = bottom + 2 * halfWidth;
  if (along < top) return [-halfWidth, -along];
  if (along < right) return [along - top - halfWidth, -halfHeight];
  if (along < bottom) return [halfWidth, along - right - halfHeight];
  if (along < left) return [halfWidth - (along - bottom), halfHeight];
  return [-halfWidth, halfHeight - (along - left)];
}

/** Smooth random values from 0 to 1 over t from 0 to 1, with the end joining the start. */
function cyclicNoise(random: Random, count: number): (t: number) => number {
  const values = Array.from({ length: count }, () => random.next());
  return (t) => {
    const position = t * count;
    const index = Math.floor(position);
    const from = values[index % count] ?? 0;
    const to = values[(index + 1) % count] ?? 0;
    const f = position - index;
    return from + (to - from) * f * f * (3 - 2 * f);
  };
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}
