import type { DistanceUnit, Language } from "@lucerna/schema";

const UNITS = {
  metres: { perSquare: 1.5, intlUnit: "meter" },
  feet: { perSquare: 5, intlUnit: "foot" },
} as const;

/** The unit of a campaign that has not chosen one. */
export function defaultDistanceUnit(language: Language): DistanceUnit {
  return language === "it" ? "metres" : "feet";
}

/** What a square is worth in a unit: 1.5 metres or 5 feet. */
export const distancePerSquare = (unit: DistanceUnit): number => UNITS[unit].perSquare;

export function formatNumber(value: number, language: Language): string {
  return new Intl.NumberFormat(language).format(value);
}

/** Distances are always stored in squares. */
export function formatDistance(
  squares: number,
  language: Language,
  unit: DistanceUnit = defaultDistanceUnit(language),
): string {
  const { perSquare, intlUnit } = UNITS[unit];
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: intlUnit,
    maximumFractionDigits: 2,
  }).format(squares * perSquare);
}
