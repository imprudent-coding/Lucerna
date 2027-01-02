import type { DiagonalRule } from "@lucerna/engine";

const STORAGE_KEY = "lucerna.diagonals";

// A browser can block the storage: reading `localStorage` itself then throws.

export function readRule(): DiagonalRule {
  try {
    return localStorage.getItem(STORAGE_KEY) === "alternating" ? "alternating" : "same";
  } catch {
    return "same";
  }
}

export function saveRule(rule: DiagonalRule): void {
  try {
    localStorage.setItem(STORAGE_KEY, rule);
  } catch {
    // The choice lasts until the tool is left.
  }
}
