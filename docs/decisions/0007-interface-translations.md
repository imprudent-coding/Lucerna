# 0007: Interface translations

## Context

The interface is in English and Italian, and every text lives in translation files. Two files
edited by hand drift apart, so machines must check that they are complete.

## Decision

**Library.** i18next with react-i18next: both are MIT, maintained, and cover plurals, number and
list formats and typed keys. The texts are `en.json` and `it.json` in `apps/web/src/i18n`, bundled
with the page. `i18n.ts` derives the keys from `en.json`, so a wrong key does not compile.

**Detection order.** The choice saved in `localStorage`, then the first of the browser's preferred
languages that the interface has, by primary subtag (`it-IT` is Italian), then English. Only a
choice made with the switch is saved. This is a small function: the detector plugin of i18next has
many more sources than needed. The list of languages is `languageSchema` in `packages/schema`.

**Errors.** `describeError` turns an error of `packages/schema` into a text. Parameters that are
themselves words, such as `of` and `expected`, are translated through `errorTerms`. The codes exist
only as types, so a test asks the TypeScript compiler for every exported type whose name ends with
`Code` and looks for a translation of each.

**`pnpm i18n:check`.** A small local script, so that all the cases are in one tested place. It fails on a key
missing in one language, an empty value, different placeholders, a plural form that the language
needs (`Intl.PluralRules` lists them: Italian also has `many`) and a key used in the code that does
not exist. Keys are found in `t(...)` and `i18nKey`. For a template such as ``t(`server.${status}`)``
at least one key must match; type checking covers the rest.

**Hard-coded text.** The local rule `lucerna/no-literal-text` looks only where a text reaches the
user: JSX content, attributes such as `aria-label` and `alt`, and `document.title`.
`eslint-plugin-i18next` does not cover `document.title`, so a local rule would be needed anyway.

## Consequences

- A new error code in `packages/schema` fails the tests until both languages have it.
- Keys must not end with a plural suffix, such as `_one` or `_other`, unless they are plurals.
- The rule does not follow variables: a text in a constant that is then rendered is not reported.
  The name "Lucerna" is such a constant.
- Translations no longer used are not reported.
