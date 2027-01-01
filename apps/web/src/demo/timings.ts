/** How many of the last updates the figures are about. */
const KEPT = 120;

export const TIMING_KINDS = ["engine", "update", "frame"] as const;
export type TimingKind = (typeof TIMING_KINDS)[number];
export type Change = "move" | "door";

export interface Summary {
  readonly median: number;
  readonly p95: number;
  readonly max: number;
}

/**
 * The time of the last updates, in milliseconds: `engine` is the computation, `update` also
 * includes passing the drawing to the browser, `frame` is the time between two frames of a drag.
 *
 * Each time is also a User Timing measure, for the browser's tools and `scripts/measure-demo.ts`.
 */
export class Timings {
  readonly #kept: Record<TimingKind, number[]> = { engine: [], update: [], frame: [] };

  add(kind: TimingKind, start: number, end: number, change: Change): void {
    const kept = this.#kept[kind];
    kept.push(end - start);
    if (kept.length > KEPT) kept.shift();
    const name = `lucerna:${kind}`;
    performance.measure(name, { start, end, detail: change });
    // Who observes the measures has received it already. Without this, they would pile up.
    performance.clearMeasures(name);
  }

  summarize(kind: TimingKind): Summary | null {
    return summarize(this.#kept[kind]);
  }
}

export function summarize(times: readonly number[]): Summary | null {
  const sorted = times.toSorted((a, b) => a - b);
  const at = (fraction: number) => sorted[Math.ceil(fraction * sorted.length) - 1] ?? NaN;
  return sorted.length === 0 ? null : { median: at(0.5), p95: at(0.95), max: at(1) };
}
