/** The server answered that this file cannot be had, or the browser that it cannot be read. */
export class FinalError extends Error {}

const DELAYS_MS = [1000, 2000, 4000, 8000, 15_000] as const;
/** A refusal can come just before the permission, so it is not believed at once. */
const FINAL_ATTEMPTS = 3;

/** Loads that are tried again when they fail. */
export class Retries {
  /** Those that failed and wait. */
  readonly #waiting = new Set<() => void>();
  /** How many times `retryNow` was called. */
  #calls = 0;

  /**
   * Waits longer after each failure, then goes on every 15 seconds. After a few refusals it only waits
   * for `retryNow`. Rejects only when it is aborted.
   */
  async run<Value>(
    load: () => Promise<Value>,
    signal: AbortSignal,
    onFailure: (error: unknown) => void,
  ): Promise<Value> {
    for (let attempt = 0; ; attempt++) {
      const calls = this.#calls;
      try {
        return await load();
      } catch (error) {
        signal.throwIfAborted();
        onFailure(error);
        signal.throwIfAborted();
        const isOver = error instanceof FinalError && attempt >= FINAL_ATTEMPTS - 1;
        // It was asked during the attempt, which had perhaps begun before the connection returned.
        if (calls === this.#calls) {
          await this.#wait(isOver ? null : (DELAYS_MS[attempt] ?? 15_000), signal);
        }
        if (calls !== this.#calls) attempt = -1;
      }
    }
  }

  /** Tries at once all that failed, and starts again from the shortest wait. */
  retryNow(): void {
    this.#calls++;
    for (const wake of [...this.#waiting]) wake();
  }

  /** Without a delay, until `retryNow`. */
  #wait(delay: number | null, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        this.#waiting.delete(wake);
        signal.removeEventListener("abort", abort);
      };
      const wake = () => {
        stop();
        resolve();
      };
      const abort = () => {
        stop();
        reject(signal.reason as Error);
      };
      const timer = delay === null ? undefined : setTimeout(wake, delay);
      this.#waiting.add(wake);
      signal.addEventListener("abort", abort);
    });
  }
}
