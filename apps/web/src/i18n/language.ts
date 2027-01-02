import { languageSchema, type Language } from "@lucerna/schema";

const STORAGE_KEY = "lucerna.language";

/**
 * The saved choice, or the first of the browser's preferred languages that the interface has, or
 * English.
 */
export function detectLanguage(saved: string | null, preferred: readonly string[]): Language {
  const primary = preferred.map((tag) => tag.split("-")[0]?.toLowerCase());
  for (const candidate of [saved, ...primary]) {
    const language = languageSchema.safeParse(candidate);
    if (language.success) return language.data;
  }
  return "en";
}

// A browser can block the storage: reading `localStorage` itself then throws.

export function readSavedLanguage(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function saveLanguage(language: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // The choice lasts until the page is closed.
  }
}

/** To follow the browser again. */
export function forgetLanguage(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing was saved.
  }
}
