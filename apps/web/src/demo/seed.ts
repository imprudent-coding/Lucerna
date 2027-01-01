const PARAMETER = "seed";
const DEFAULT_SEED = 1;
const MAX_SEED = 1_000_000;

/** The number of the map in the query of the address, or the default if there is no valid one. */
export function readSeed(query: string): number {
  const text = new URLSearchParams(query).get(PARAMETER) ?? "";
  const seed = Number(text);
  return /^\d+$/.test(text) && Number.isSafeInteger(seed) ? seed : DEFAULT_SEED;
}

export function randomSeed(): number {
  return Math.floor(Math.random() * MAX_SEED);
}

/** Writes the number in the address, so that the same map can be opened again. */
export function showSeed(seed: number): void {
  const url = new URL(window.location.href);
  url.searchParams.set(PARAMETER, String(seed));
  window.history.replaceState(null, "", url);
}
