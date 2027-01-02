import { distance, type Point } from "@lucerna/engine";
import { cornersOf, type Fill, type MapShape, type Stroke } from "./shapes.ts";

/** What one instance draws, as the shader of `pixi-shapes.ts` knows it. */
const TRIANGLE = 0;
const SEGMENT = 1;
const DISC = 2;
const RING = 3;

/**
 * Numbers of one instance:
 * - 4: two points; of a disc and a ring, the center and the radius;
 * - 4: half width, dash, space, and length of the line before it; of a triangle, its third point;
 * - 3: kind, 1 if the width is in pixels of the page, 1 if the radius is;
 * - 4: color, multiplied by its alpha.
 */
export const INSTANCE_LENGTH = 15;

type Color = readonly [red: number, green: number, blue: number, alpha: number];

export interface ShapeTools {
  /** From 0 to 1, not multiplied. Throws if the color is not valid. */
  readonly readColor: (color: string) => Color;
  /** Indexes of the corners of the triangles, from the coordinates in a row. */
  readonly triangulate: (coordinates: number[]) => number[];
}

/** The instances of a shape in drawing order: first what fills it. None for a label. */
export function toInstances(shape: MapShape, { readColor, triangulate }: ShapeTools): number[] {
  if (shape.kind === "label") return [];
  const colorOf = ({ color, alpha: opacity = 1 }: Stroke | Fill) => {
    const [red, green, blue, ownAlpha] = readColor(color);
    const alpha = ownAlpha * opacity;
    return [red * alpha, green * alpha, blue * alpha, alpha];
  };
  const { stroke } = shape;
  const isScreen = stroke?.unit === "map" ? 0 : 1;
  const [dash = 0, space = 0] = stroke?.dash ?? [];
  const numbers: number[] = [];

  if (shape.kind === "circle" || shape.kind === "point") {
    const { radius } = shape;
    const center = shape.kind === "circle" ? shape.center : shape.position;
    const isPoint = shape.kind === "point" ? 1 : 0;
    if (shape.fill) {
      numbers.push(...center, radius, 0, 0, 0, 0, 0, DISC, 0, isPoint, ...colorOf(shape.fill));
    }
    if (stroke) {
      numbers.push(...center, radius, 0, stroke.width / 2, dash, space, 0);
      numbers.push(RING, isScreen, isPoint, ...colorOf(stroke));
    }
    return numbers;
  }

  const points = shape.kind === "rect" ? cornersOf(shape.rect) : shape.points;
  if (shape.kind !== "line" && shape.fill) {
    const color = colorOf(shape.fill);
    const corners = triangulate(points.flat());
    for (let i = 0; i + 2 < corners.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => points[corners[i + corner] ?? 0] as Point);
      if (a && b && c) numbers.push(...a, ...b, ...c, 0, 0, TRIANGLE, 0, 0, ...color);
    }
  }
  const [first] = points;
  if (!stroke || !first) return numbers;
  const color = colorOf(stroke);
  const ends = [...points.slice(1), ...(shape.kind === "line" ? [] : [first])];
  let start = first;
  let before = 0;
  // A line with one point is a dot.
  for (const end of ends.length > 0 ? ends : [first]) {
    numbers.push(...start, ...end, stroke.width / 2, dash, space, before);
    numbers.push(SEGMENT, isScreen, 0, ...color);
    before += distance(start, end);
    start = end;
  }
  return numbers;
}
