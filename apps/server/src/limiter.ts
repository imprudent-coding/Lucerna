import { createHmac, randomBytes } from "node:crypto";

const SLOTS = 65_536;

export interface Limiter {
  /** Counts an attempt. Returns 0, or how many seconds to wait if there were too many. */
  take(key: string): number;
  /** For an attempt that turned out not to count. */
  giveBack(key: string): void;
}

/**
 * Allows `burst` attempts at once for each key, then one every `everyMs`. The memory is fixed: each
 * key has a place chosen by a secret hash, so filling the table with made-up keys forgets nothing.
 * Two keys in the same place share their attempts.
 */
export function createLimiter({ burst, everyMs }: { burst: number; everyMs: number }): Limiter {
  /** When each place will have all its attempts again, on the clock of `performance.now()`. */
  const fullAt = new Float64Array(SLOTS);
  const secret = randomBytes(32);
  const slotOf = (key: string) =>
    createHmac("sha256", secret).update(key).digest().readUInt32LE() % SLOTS;

  return {
    take(key) {
      const slot = slotOf(key);
      const now = performance.now();
      const next = Math.max(fullAt[slot] ?? 0, now) + everyMs;
      const wait = next - now - burst * everyMs;
      if (wait > 0) return Math.ceil(wait / 1000);
      fullAt[slot] = next;
      return 0;
    },
    giveBack(key) {
      const slot = slotOf(key);
      fullAt[slot] = (fullAt[slot] ?? 0) - everyMs;
    },
  };
}
