import type { i18n } from "i18next";
import type en from "./en.json";

/** An error from `@lucerna/schema`. A code without a translation does not fit this type. */
export interface TranslatableError {
  code: keyof typeof en.errors;
  params: object;
}

export function describeError(i18n: i18n, { code, params }: TranslatableError): string {
  const values: Record<string, unknown> = { ...params };
  for (const [name, value] of Object.entries(values)) {
    const term = `errorTerms.${name}.${String(value)}`;
    if (i18n.exists(term)) values[name] = i18n.t(term as "errorTerms.of.value");
  }
  // A reason without a text of its own has that of the error.
  const context = limitsContext(params) ?? ("reason" in params ? params.reason : undefined);
  if (context) values.context = context;
  return i18n.t(`errors.${code}`, values);
}

/** Tells which limits an `out_of_range` error has. The other errors have none. */
function limitsContext(params: object): "min" | "max" | "both" | undefined {
  if ("min" in params) return "max" in params ? "both" : "min";
  return "max" in params ? "max" : undefined;
}
