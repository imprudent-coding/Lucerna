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

const separatorsOf = (language: Language) =>
  language === "it" ? { decimal: ",", other: "." } : { decimal: ".", other: "," };

/**
 * Reads what the user typed. Both the comma and the point are for the decimals, as many use the
 * keyboard of another country, except that `1,000` in English and `1.000` in Italian are a thousand.
 * Null if it is not a number.
 */
export function parseNumber(text: string, language: Language): number | null {
  const { other } = separatorsOf(language);
  const trimmed = text.trim();
  const isThousands = new RegExp(`^-?[1-9]\\d{0,2}\\${other}\\d{3}$`).test(trimmed);
  const plain = isThousands ? trimmed.replace(other, "") : trimmed.replace(",", ".");
  return /^-?(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : null;
}

/** As `parseNumber` reads it, for a field. */
export const writeNumber = (value: number, language: Language): string =>
  String(value).replace(".", separatorsOf(language).decimal);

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
