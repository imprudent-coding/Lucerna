import type { Point } from "@lucerna/engine";
import type { Triangles } from "./fans.ts";

/** A side of the polygon that goes down, from a smaller `y` to a larger one. */
interface Side {
  readonly top: Point;
  readonly bottom: Point;
}

const xAt = ({ top, bottom }: Side, y: number) =>
  top[0] + ((y - top[1]) / (bottom[1] - top[1])) * (bottom[0] - top[0]);

/**
 * Triangles for the inside of any polygon, by the even-odd rule of the engine, which also holds where
 * the polygon crosses itself. Horizontal lines through every vertex and crossing cut it into bands,
 * and inside a band the sides never meet.
 */
export function fillEvenOdd(polygon: readonly Point[]): Triangles {
  const sides = polygon
    .map((point, i): Side => {
      const next = polygon[(i + 1) % polygon.length] ?? point;
      return point[1] < next[1] ? { top: point, bottom: next } : { top: next, bottom: point };
    })
    .filter(({ top, bottom }) => top[1] < bottom[1])
    .sort((a, b) => a.top[1] - b.top[1]);

  const cuts = new Set(sides.flatMap(({ top, bottom }) => [top[1], bottom[1]]));
  for (const [i, a] of sides.entries()) {
    for (let j = i + 1; j < sides.length; j++) {
      const b = sides[j];
      if (!b || b.top[1] >= a.bottom[1]) break;
      const y = crossing(a, b);
      if (y !== null) cuts.add(y);
    }
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const lines = [...cuts].sort((a, b) => a - b);
  let active: Side[] = [];
  let next = 0;
  for (const [i, top] of lines.entries()) {
    const bottom = lines[i + 1];
    if (bottom === undefined) break;
    active = active.filter((side) => side.bottom[1] > top);
    for (let side = sides[next]; side && side.top[1] <= top; side = sides[++next]) {
      active.push(side);
    }
    const middle = (top + bottom) / 2;
    const row = active
      .map((side) => ({ side, x: xAt(side, middle) }))
      .sort((a, b) => a.x - b.x)
      .map(({ side }) => side);
    for (let k = 0; k + 1 < row.length; k += 2) {
      const [left, right] = [row[k], row[k + 1]];
      if (!left || !right) break;
      const first = positions.length / 2;
      positions.push(xAt(left, top), top, xAt(right, top), top);
      positions.push(xAt(left, bottom), bottom, xAt(right, bottom), bottom);
      indices.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** Where two sides cross, or null if they do not. Meeting at an end is not crossing. */
function crossing(a: Side, b: Side): number | null {
  const top = Math.max(a.top[1], b.top[1]);
  const bottom = Math.min(a.bottom[1], b.bottom[1]);
  const before = xAt(a, top) - xAt(b, top);
  const after = xAt(a, bottom) - xAt(b, bottom);
  if (before * after >= 0) return null;
  return top + (bottom - top) * (before / (before - after));
}
