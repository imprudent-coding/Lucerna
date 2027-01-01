import type { Area } from "./map-renderer.ts";

export interface Triangles {
  /** x and y of each vertex. */
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/**
 * Splits areas into the triangles between their center and each side. It is exact for these areas,
 * and much faster than the triangulation of a generic polygon.
 */
export function toTriangles(areas: readonly Area[]): Triangles {
  const drawn = areas.filter(({ polygon }) => polygon.length >= 3);
  const sides = drawn.reduce((sum, { polygon }) => sum + polygon.length, 0);
  const positions = new Float32Array(2 * (sides + drawn.length));
  const indices = new Uint32Array(3 * sides);
  let vertex = 0;
  let index = 0;
  for (const { center, polygon } of drawn) {
    const first = vertex + 1;
    positions.set(center, 2 * vertex);
    for (const [i, point] of polygon.entries()) {
      positions.set(point, 2 * (first + i));
      indices[index++] = vertex;
      indices[index++] = first + i;
      indices[index++] = first + ((i + 1) % polygon.length);
    }
    vertex += polygon.length + 1;
  }
  return { positions, indices };
}
