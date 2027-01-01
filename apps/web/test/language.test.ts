import type { Language } from "@lucerna/schema";
import { createInstance } from "i18next";
import { expect, test } from "vitest";
import { createI18n } from "../src/i18n/i18n.ts";
import { detectLanguage } from "../src/i18n/language.ts";

test.each<[string | null, string[], Language]>([
  ["it", ["en-US"], "it"],
  ["en", ["it-IT"], "en"],
  [null, ["it-IT", "en"], "it"],
  [null, ["IT"], "it"],
  [null, ["fr-FR", "it", "en"], "it"],
  [null, ["en-GB", "it"], "en"],
  [null, ["fr-FR"], "en"],
  [null, [], "en"],
  ["fr", ["it"], "it"],
  ["", ["de"], "en"],
])("saved %j and preferred %j give %s", (saved, preferred, expected) => {
  expect(detectLanguage(saved, preferred)).toBe(expected);
});

test("a text missing in Italian is shown in English", () => {
  const i18n = createI18n("it");
  i18n.addResource("en", "translation", "only.english", "English text");
  expect(i18n.t("only.english", { defaultValue: "missing" })).toBe("English text");
});

test("plurals follow the language", () => {
  const i18n = createInstance();
  const forms = {
    en: { squares_one: "{{count}} square", squares_other: "{{count}} squares" },
    it: {
      squares_one: "{{count}} quadretto",
      squares_many: "{{count}} di quadretti",
      squares_other: "{{count}} quadretti",
    },
  };
  void i18n.init({
    initAsync: false,
    resources: { en: { translation: forms.en }, it: { translation: forms.it } },
  });
  const say = (lng: Language, count: number) =>
    i18n.t("squares", { lng, count, defaultValue: "missing" });
  expect([0, 1, 2].map((count) => say("en", count))).toEqual([
    "0 squares",
    "1 square",
    "2 squares",
  ]);
  expect([0, 1, 2, 1_000_000].map((count) => say("it", count))).toEqual([
    "0 quadretti",
    "1 quadretto",
    "2 quadretti",
    "1000000 di quadretti",
  ]);
});

test("a wrong key does not compile", () => {
  const i18n = createI18n("en");
  // @ts-expect-error: this key does not exist.
  expect(i18n.t("app.titel")).toBe("app.titel");
});
