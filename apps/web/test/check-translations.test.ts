import { expect, test } from "vitest";
import { checkTranslations } from "../scripts/check-translations.ts";

const source = (text: string) => [{ path: "a.tsx", text }];

test("complete translations have no problems", () => {
  const en = { a: { b: "Hi {{name}}" }, n_one: "One", n_other: "{{count}} things" };
  const it = {
    a: { b: "{{ name }}, ciao" },
    n_one: "Una",
    n_many: "{{count}}",
    n_other: "{{count}}",
  };
  const code = `
    t("a.b"); i18n.t("n", { count }); t(\`a.\${x}\`); t(ok ? "a.b" : "n"); t(key); other("zzz");
    const e = <Trans i18nKey="a.b" />;`;
  expect(checkTranslations({ en, it }, source(code))).toEqual([]);
});

test.each<[string, object, object, string[]]>([
  ["a key missing in Italian", { a: "A", b: "B" }, { a: "A" }, ['it: missing key "b"']],
  ["a key missing in English", { a: "A" }, { a: "A", b: "B" }, ['en: missing key "b"']],
  ["an empty value", { a: "A" }, { a: " " }, ['it: "a" is empty']],
  ["a value that is not a text", { a: "A" }, { a: 1 }, ['it: "a" is not a text']],
  [
    "a text where the other language has a group",
    { a: "A" },
    { a: { b: "B" } },
    ['it: missing key "a"', 'en: missing key "a.b"'],
  ],
  [
    "different placeholders",
    { a: "{{x}}" },
    { a: "{{y}}" },
    ['en: "a" lacks the placeholder {{y}}', 'it: "a" lacks the placeholder {{x}}'],
  ],
  [
    "a placeholder with another format",
    { a: "{{x, number}}" },
    { a: "{{x}} {{x, number}}" },
    ['en: "a" lacks the placeholder {{x}}'],
  ],
  [
    "a missing plural form",
    { a_one: "1", a_other: "2" },
    { a_one: "1", a_other: "2" },
    ['it: missing plural form "a_many"'],
  ],
  [
    "a plural in one language only",
    { a: "A" },
    { a_one: "1", a_many: "3", a_other: "2" },
    ['en: missing plural form "a_one"', 'en: missing plural form "a_other"'],
  ],
  [
    "a plural form without the number",
    { a_one: "One", a_other: "Some" },
    { a_one: "{{count}}", a_many: "{{count}}", a_other: "{{count}}" },
    ['en: "a_other" lacks the placeholder {{count}}'],
  ],
])("%s is a problem", (_, en, it, expected) => {
  expect(checkTranslations({ en, it }, [])).toEqual(expected);
});

test.each([
  [`t("b")`, 'a.tsx:1: unknown key "b"'],
  [`\n\ni18n.t("a.x")`, 'a.tsx:3: unknown key "a.x"'],
  ["t(`b.${x}`)", 'a.tsx:1: unknown key "b.${…}"'],
  [`t(ok ? "a.b" : "c")`, 'a.tsx:1: unknown key "c"'],
  [`t(["a.b", "c"])`, 'a.tsx:1: unknown key "c"'],
  [`t("a")`, 'a.tsx:1: unknown key "a"'],
  [`t("aXb")`, 'a.tsx:1: unknown key "aXb"'],
  [`const e = <Trans i18nKey="c" />`, 'a.tsx:1: unknown key "c"'],
  [`const e = <Trans i18nKey={"c"} />`, 'a.tsx:1: unknown key "c"'],
])("the code %s is a problem", (code, expected) => {
  const texts = { a: { b: "B" } };
  expect(checkTranslations({ en: texts, it: texts }, source(code))).toEqual([expected]);
});
