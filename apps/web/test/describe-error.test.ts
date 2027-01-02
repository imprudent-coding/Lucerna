import { readFileSync } from "node:fs";
import path from "node:path";
import {
  conditionSchema,
  parseVttScene,
  type Language,
  type SceneErrorCode,
  type SceneErrorParams,
} from "@lucerna/schema";
import ts from "typescript";
import { expect, test } from "vitest";
import { describeError, type TranslatableError } from "../src/i18n/describe-error.ts";
import en from "../src/i18n/en.json";
import { createI18n } from "../src/i18n/i18n.ts";
import it from "../src/i18n/it.json";

const root = path.resolve(import.meta.dirname, "../../..");

function inspectSchemaPackage() {
  const entry = path.join(root, "packages/schema/src/index.ts");
  const program = ts.createProgram([entry], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2024,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(entry);
  const module = source && checker.getSymbolAtLocation(source);
  if (!module) throw new Error("packages/schema has no exports");
  const symbols = checker
    .getExportsOfModule(module)
    .map((symbol) =>
      symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol,
    );
  return { checker, source, symbols };
}

/**
 * The codes of every type exported by `packages/schema` whose name ends with `Code`. They exist
 * only as types, so the compiler lists them: a new list is found without changing this test.
 */
function listExportedCodes(): Map<string, string[]> {
  const { checker, symbols } = inspectSchemaPackage();
  const lists = new Map<string, string[]>();
  for (const symbol of symbols) {
    if (!symbol.name.endsWith("Code")) continue;
    const type = checker.getDeclaredTypeOfSymbol(symbol);
    const members = type.isUnion() ? type.types : [type];
    lists.set(
      symbol.name,
      members.map((member) => {
        if (!member.isStringLiteral()) throw new Error(`${symbol.name} is not a list of texts`);
        return member.value;
      }),
    );
  }
  return lists;
}

test("every exported error code is translated in both languages", { timeout: 30_000 }, () => {
  const lists = listExportedCodes();
  expect(lists.get("SceneErrorCode")).toContain("bad_link");
  const codes = [...lists.values()].flat();
  for (const texts of [en, it]) {
    const translated = Object.keys(texts.errors);
    expect(codes.filter((code) => !translated.includes(code))).toEqual([]);
  }
});

/**
 * The terms that the exported types whose name ends with `Params` allow for a parameter, from its
 * type. A parameter that is any text lists them in the comment of its code instead.
 */
function listTerms(parameter: "of" | "expected"): string[] {
  const { checker, source, symbols } = inspectSchemaPackage();
  const terms = new Set<string>();
  for (const symbol of symbols.filter(({ name }) => name.endsWith("Params"))) {
    for (const code of checker.getDeclaredTypeOfSymbol(symbol).getProperties()) {
      const property = checker.getTypeOfSymbolAtLocation(code, source).getProperty(parameter);
      if (!property) continue;
      const type = checker.getTypeOfSymbolAtLocation(property, source);
      for (const member of type.isUnion() ? type.types : [type]) {
        if (member.isStringLiteral()) terms.add(member.value);
      }
      const comment = ts.displayPartsToString(code.getDocumentationComment(checker));
      const [subject, ...listed] = [...comment.matchAll(/`(\w+)`/g)].map((match) => match[1] ?? "");
      if (subject === parameter) for (const term of listed) terms.add(term);
    }
  }
  return [...terms];
}

test("every term used in error parameters is translated", { timeout: 30_000 }, () => {
  const terms = { of: listTerms("of"), expected: listTerms("expected") };
  expect(terms.of).toEqual(expect.arrayContaining(["value", "length", "count", "total_points"]));
  expect(terms.expected).toEqual(expect.arrayContaining(["integer", "array", "point"]));
  for (const { errorTerms } of [en, it]) {
    expect(terms.of.filter((term) => !(term in errorTerms.of))).toEqual([]);
    expect(terms.expected.filter((term) => !(term in errorTerms.expected))).toEqual([]);
  }
});

const samples: { [Code in SceneErrorCode]: SceneErrorParams[Code] } = {
  not_an_object: {},
  wrong_format: { expected: "vtt-scene" },
  unsupported_version: { supported: 1, received: 2 },
  missing_field: {},
  wrong_type: { expected: "integer" },
  invalid_value: { allowed: ["door", "window"] },
  out_of_range: { of: "count", max: 5_000 },
  unknown_key: { key: "colour" },
  duplicate_id: { id: "w1" },
  point_outside_image: { width: 2100, height: 1400 },
  degenerate_geometry: {},
  bad_color: {},
  aspect_ratio_mismatch: { expectedWidth: 300, expectedHeight: 200, width: 100, height: 400 },
  bad_id: {},
  control_character: {},
  blank_text: {},
  bad_link: {},
  bad_encoding: {},
  duplicate_marker: { slot: "prone" },
  unknown_reference: { id: "c1" },
};

test.each(Object.entries(samples))("the text of %s uses only parameters it has", (code, params) => {
  for (const texts of [en, it]) {
    const text = texts.errors[code as SceneErrorCode];
    const names = [...text.matchAll(/\{\{(\w+)/g)].map((match) => match[1]);
    expect(Object.keys(params)).toEqual(expect.arrayContaining(names));
  }
});

test.each<[Language, TranslatableError, string]>([
  ["en", { code: "wrong_type", params: { expected: "array" } }, "Expected: list."],
  ["it", { code: "wrong_type", params: { expected: "array" } }, "Previsto: elenco."],
  ["it", { code: "wrong_type", params: { expected: "date" } }, "Previsto: date."],
  ["en", { code: "invalid_value", params: { allowed: ["a", "b", "c"] } }, "a, b, or c."],
  ["it", { code: "invalid_value", params: { allowed: ["a", "b", "c"] } }, "a, b o c."],
  ["it", { code: "duplicate_marker", params: { slot: "unconscious" } }, "privo di sensi."],
  ["it", { code: "not_found", params: { of: "token", id: "t1" } }, "non trovato: pedina."],
  ["en", { code: "out_of_range", params: { of: "length", max: 12000 } }, "Maximum: 12,000."],
  ["it", { code: "out_of_range", params: { of: "length", max: 12000 } }, "Massimo: 12.000."],
  ["en", { code: "out_of_range", params: { of: "value", min: 1 } }, "value. Minimum: 1."],
  [
    "en",
    { code: "out_of_range", params: { of: "value", min: 1, max: 9 } },
    "value. Minimum: 1. Maximum: 9.",
  ],
  ["en", { code: "out_of_range", params: { of: "value" } }, "Out of range: value."],
])("in %s, %j", (language, error, expected) => {
  expect(describeError(createI18n(language), error)).toContain(expected);
});

test("an id that only the program knows is not shown", () => {
  for (const language of ["en", "it"] as const) {
    const error = { code: "not_found", params: { of: "campaign", id: "3f9c-raw" } } as const;
    expect(describeError(createI18n(language), error)).not.toContain("3f9c-raw");
  }
});

test("text from a file is shown as it is", () => {
  const key = "<b> {{of}} $t(app.title)";
  const result = parseVttScene({ format: "vtt-scene", version: 1, [key]: 1 });
  const error = result.ok ? undefined : result.errors.find(({ code }) => code === "unknown_key");
  if (!error) throw new Error("The file should be rejected for the unknown field");
  expect(describeError(createI18n("en"), error)).toBe(`Unknown field: ${key}.`);
});

test("glossary terms are those of the specification", () => {
  const spec = readFileSync(path.join(root, "docs/SPEC.md"), "utf8");
  const table = spec.split("### Glossary")[1]?.split("\n## ")[0] ?? "";
  const glossary = new Map<string, string>();
  for (const [, english = "", italian = ""] of table.matchAll(/^\| (.+?) \| (.+?) \|$/gm)) {
    const translations = italian.toLowerCase().split(", ");
    for (const [index, term] of english.toLowerCase().split(", ").entries()) {
      glossary.set(term, translations[index] ?? "");
    }
  }

  for (const condition of conditionSchema.options) {
    expect(it.errorTerms.slot[condition]).toBe(glossary.get(condition));
  }
  expect(it.errorTerms.slot.exhaustion).toBe(glossary.get("exhaustion"));
  expect(it.errorTerms.slot.concentration).toBe(glossary.get("concentration"));
  for (const term of ["scene", "token", "appearance"] as const) {
    expect(it.errorTerms.of[term]).toBe(glossary.get(term));
  }
});

test.each([
  "changed_elsewhere",
  "zone_crosses_itself",
  "opening_off_wall",
  "no_combat",
  "combat_already_started",
  "no_combatants",
  "first_turn",
  "not_down",
  "unlimited_uses",
] as const)("the reason %s has a text of its own", (reason) => {
  const code = "not_applicable";
  for (const language of ["en", "it"] as const) {
    const i18n = createI18n(language);
    const usual = describeError(i18n, { code, params: {} });
    expect(describeError(i18n, { code, params: { reason, id: "x" } })).not.toBe(usual);
    expect(describeError(i18n, { code, params: { reason: "not_supported" } })).toBe(usual);
  }
});
