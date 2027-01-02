import type { Opening, Wall } from "./geometry.ts";

/**
 * Distance in pixels within which an opening lies on a wall. It absorbs the imprecision of
 * coordinates read from an image, and is well below the thickness of a drawn wall.
 */
export const WALL_TOLERANCE = 2;

/** Wall segments as consecutive `x0, y0, x1, y1`: flat, because every opening scans them all. */
export function listSegments(walls: readonly Wall[]): Float64Array {
  return Float64Array.from(
    walls.flatMap(({ points }) =>
      points.slice(1).flatMap((point, index) => [...(points[index] ?? point), ...point]),
    ),
  );
}

/**
 * Tells whether walls run along the whole opening, possibly more than one. Each wall segment is
 * clipped to the strip around the opening and projected on it; the projections must cover it.
 */
export function isOnWall(opening: Opening, segments: Float64Array): boolean {
  const [x, y] = opening.from;
  const length = Math.hypot(opening.to[0] - x, opening.to[1] - y);
  const dirX = (opening.to[0] - x) / length;
  const dirY = (opening.to[1] - y) / length;

  // Intervals are grouped by where they start, which avoids sorting them: two that start in the
  // same cell are never farther apart than the tolerance.
  const cells = Math.floor(length / WALL_TOLERANCE) + 2;
  const starts = new Float64Array(cells).fill(Infinity);
  const ends = new Float64Array(cells).fill(-Infinity);

  for (let i = 0; i < segments.length; i += 4) {
    const dx0 = (segments[i] ?? 0) - x;
    const dy0 = (segments[i + 1] ?? 0) - y;
    const dx1 = (segments[i + 2] ?? 0) - x;
    const dy1 = (segments[i + 3] ?? 0) - y;
    const across0 = dx0 * dirY - dy0 * dirX;
    const across1 = dx1 * dirY - dy1 * dirX;

    // The part of the segment inside the strip, as fractions of the segment.
    let enter = 0;
    let leave = 1;
    const slope = across1 - across0;
    if (slope === 0) {
      if (Math.abs(across0) > WALL_TOLERANCE) continue;
    } else {
      const a = (-WALL_TOLERANCE - across0) / slope;
      const b = (WALL_TOLERANCE - across0) / slope;
      enter = Math.max(enter, Math.min(a, b));
      leave = Math.min(leave, Math.max(a, b));
      if (enter > leave) continue;
    }

    const along0 = dx0 * dirX + dy0 * dirY;
    const along1 = dx1 * dirX + dy1 * dirY;
    const a = along0 + enter * (along1 - along0);
    const b = along0 + leave * (along1 - along0);
    const start = Math.max(Math.min(a, b), 0);
    const end = Math.max(a, b);
    if (end < -WALL_TOLERANCE || start > length + WALL_TOLERANCE) continue;
    const cell = Math.floor(start / WALL_TOLERANCE);
    starts[cell] = Math.min(starts[cell] ?? Infinity, start);
    ends[cell] = Math.max(ends[cell] ?? -Infinity, end);
  }

  let covered = 0;
  let found = false;
  for (const [cell, start] of starts.entries()) {
    if (start === Infinity) continue;
    // What starts after the end of the opening cannot open a gap in it.
    if (start > covered + WALL_TOLERANCE) break;
    covered = Math.max(covered, ends[cell] ?? 0);
    found = true;
  }
  return found && covered >= length - WALL_TOLERANCE;
}
