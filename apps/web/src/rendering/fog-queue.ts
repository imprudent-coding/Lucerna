import type { MapFog } from "./map-view.ts";

/**
 * The fog waits for the characters: what they see from a new place appears when their tokens arrive there. Each
 * fog waits as long as a token slides, also while others arrive, so it follows a token that never stops.
 */
export class FogQueue {
  #shown: MapFog | null = null;
  #waiting: { readonly fog: MapFog; readonly due: number }[] = [];

  /** Without `delay` the fog is shown at once, and so is no older one any more. */
  set(fog: MapFog | null, now: number, delay: number): void {
    const last = this.#waiting.at(-1)?.fog ?? this.#shown;
    if (fog === last) return;
    if (fog && fog.basis === last?.basis && delay > 0) {
      this.at(now);
      this.#waiting.push({ fog, due: now + delay });
      return;
    }
    this.#waiting = [];
    this.#shown = fog;
  }

  /** What to draw now. */
  at(now: number): MapFog | null {
    for (let next = this.#waiting[0]; next && next.due <= now; next = this.#waiting[0]) {
      this.#shown = next.fog;
      this.#waiting.shift();
    }
    return this.#shown;
  }

  /** When the last one will be shown, if it still waits. */
  get due(): number | null {
    return this.#waiting.at(-1)?.due ?? null;
  }
}
