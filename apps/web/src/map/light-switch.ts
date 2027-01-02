import { useSyncExternalStore } from "react";

const STORAGE_KEY = "lucerna.light";

// The choice is of this window and outlives a reload. A browser can block the storage: reading
// `sessionStorage` itself then throws, and the choice lasts until the page is closed.

function readSaved(): boolean {
  try {
    return sessionStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

let isShown = readSaved();
const listeners = new Set<() => void>();

/** Shows or hides the light on the GM's map. It changes nothing for the players. */
export function toggleLight(): void {
  isShown = !isShown;
  try {
    if (isShown) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, "off");
  } catch {
    // See above.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useIsLightShown = () => useSyncExternalStore(subscribe, () => isShown);
