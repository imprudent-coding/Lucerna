import type { AmbientLight, Light, Zone } from "@lucerna/schema";
import {
  distance,
  EPSILON,
  pointInPolygon,
  segment as segmentOf,
  segmentIntersection,
  type Point,
  type Segment,
} from "./geometry.ts";
import type { Obstacles } from "./reach.ts";

/** How far daylight goes indoors from an opening, in squares. `dim` is added to `bright`. */
export const DAYLIGHT = {
  day: { bright: 4, dim: 4 },
  twilight: { bright: 0, dim: 4 },
} as const;

/** How far from an opening each side is looked at, in squares: the middle of the square beside it. */
const BESIDE = 0.5;
/** Distance of the outermost sources from the ends of the opening, in squares. */
const INSET = 0.05;
/** The widest openings have sources more than a square apart. */
const MAX_SOURCES = 32;
/** Neutral: it does not tint the map. */
const COLOR = "#ffffff";

/** The ambient light that enters from one place of an opening. Its id is that of the opening. */
export interface DaylightSource extends Light {
  /** Towards the indoor side, as a vector of length 1. It lights only that side. */
  readonly inwards: Point;
}

/**
 * The sources that stand for the ambient light in the openings that let it through, where one side is
 * indoors and the other is not. They are at most about a square apart, so that light comes from the
 * whole width of an opening. One at a time, and null for a place without such sides, as each needs work.
 */
export function* daylightSources(
  { openings, segments }: Pick<Obstacles, "openings" | "segments">,
  scene: {
    readonly ambientLight: AmbientLight;
    readonly zones: readonly Zone[];
    readonly grid: { readonly size: number };
  },
): Generator<DaylightSource | null, void> {
  const { ambientLight, zones, grid } = scene;
  if (ambientLight === "night" || zones.length === 0) return;
  const isIndoors = (point: Point) => zones.some(({ polygon }) => pointInPolygon(point, polygon));
  const beside = BESIDE * grid.size;
  for (const { id, segment } of openings) {
    const [nx, ny] = acrossOf(segment);
    for (const [x, y] of placesOn(segment, grid.size)) {
      const isIn = isIndoors([x + nx * beside, y + ny * beside]);
      const isOut = !isIndoors([x - nx * beside, y - ny * beside]);
      const inwards: Point = isIn ? [nx, ny] : [-nx, -ny];
      const outside: Point = [x - inwards[0] * beside, y - inwards[1] * beside];
      yield isIn === isOut && isClear([x, y], outside, segments)
        ? { id, position: [x, y], ...DAYLIGHT[ambientLight], color: COLOR, inwards }
        : null;
    }
  }
}

/** What is beyond another wall is not what the opening faces. */
function isClear([x, y]: Point, to: Point, walls: readonly Segment[]): boolean {
  const way = segmentOf([x, y], to);
  const left = Math.min(x, to[0]) - EPSILON;
  const right = Math.max(x, to[0]) + EPSILON;
  const top = Math.min(y, to[1]) - EPSILON;
  const bottom = Math.max(y, to[1]) + EPSILON;
  return walls.every(
    (wall) =>
      (wall.ax < left && wall.bx < left) ||
      (wall.ax > right && wall.bx > right) ||
      (wall.ay < top && wall.by < top) ||
      (wall.ay > bottom && wall.by > bottom) ||
      segmentIntersection(way, wall) === null,
  );
}

function placesOn({ ax, ay, bx, by }: Segment, gridSize: number): Point[] {
  const width = distance([ax, ay], [bx, by]);
  const count = Math.min(MAX_SOURCES, Math.max(2, Math.round(width / gridSize) + 1));
  const inset = Math.min(INSET * gridSize, width / 4) / width;
  return Array.from({ length: count }, (_, i): Point => {
    const t = inset + (i / (count - 1)) * (1 - 2 * inset);
    return [ax + t * (bx - ax), ay + t * (by - ay)];
  });
}

function acrossOf({ ax, ay, bx, by }: Segment): Point {
  const width = distance([ax, ay], [bx, by]);
  return [(ay - by) / width, (bx - ax) / width];
}
