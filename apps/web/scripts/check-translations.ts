import ts from "typescript";

/** A file to check, given as its path and its text. */
export interface SourceFile {
  path: string;
  text: string;
}

const PLURAL_KEY = /^(.+)_(zero|one|two|few|many|other)$/;
const PLACEHOLDER = /\{\{(.+?)\}\}/g;

interface Leaf {
  key: string;
  value: unknown;
  /** The key without its plural suffix. */
  base: string;
  category: string | undefined;
}

/**
 * Finds the problems of the translations, given as the decoded JSON file of each language, and of
 * the keys used in the sources. An empty list means that all is well.
 */
export function checkTranslations(
  locales: Record<string, unknown>,
  sources: readonly SourceFile[],
): string[] {
  const problems: string[] = [];
  const languages = Object.entries(locales).map(([language, texts]) => ({
    language,
    leaves: Map.groupBy(listLeaves(texts), (leaf) => leaf.base),
  }));
  const bases = new Set(languages.flatMap(({ leaves }) => [...leaves.keys()]));

  for (const base of bases) {
    const all = languages.flatMap(({ leaves }) => leaves.get(base) ?? []);
    const isPlural = all.some((leaf) => leaf.category !== undefined);
    const expected = new Set(all.flatMap((leaf) => listPlaceholders(leaf.value)));

    for (const { language, leaves } of languages) {
      const found = leaves.get(base);
      if (!found) {
        problems.push(`${language}: missing key "${base}"`);
        continue;
      }
      if (isPlural) {
        const { pluralCategories } = new Intl.PluralRules(language).resolvedOptions();
        for (const category of pluralCategories) {
          if (!found.some((leaf) => leaf.category === category)) {
            problems.push(`${language}: missing plural form "${base}_${category}"`);
          }
        }
      }
      for (const leaf of found) problems.push(...checkLeaf(language, leaf, expected));
    }
  }

  for (const { location, parts } of sources.flatMap(listUsedKeys)) {
    const pattern = new RegExp(`^${parts.map(escapeRegExp).join(".+")}$`);
    if (![...bases].some((base) => pattern.test(base))) {
      problems.push(`${location}: unknown key "${parts.join("${…}")}"`);
    }
  }
  return problems;
}

function checkLeaf(language: string, leaf: Leaf, expected: Set<string>): string[] {
  const { key, value, category } = leaf;
  if (typeof value !== "string") return [`${language}: "${key}" is not a text`];
  if (value.trim() === "") return [`${language}: "${key}" is empty`];

  const found = new Set(listPlaceholders(value));
  // A form such as "one" can say the number in words.
  const canOmitCount = category !== undefined && category !== "other";
  return [...expected]
    .filter((placeholder) => !found.has(placeholder))
    .filter((placeholder) => !(canOmitCount && /^count\b/.test(placeholder)))
    .map((placeholder) => `${language}: "${key}" lacks the placeholder {{${placeholder}}}`);
}

function listLeaves(texts: unknown, prefix = ""): Leaf[] {
  if (typeof texts === "object" && texts !== null && !Array.isArray(texts)) {
    return Object.entries(texts).flatMap(([name, value]) =>
      listLeaves(value, prefix === "" ? name : `${prefix}.${name}`),
    );
  }
  const plural = PLURAL_KEY.exec(prefix);
  return [{ key: prefix, value: texts, base: plural?.[1] ?? prefix, category: plural?.[2] }];
}

/** With their format, because a number formatted in one language only is a mistake. */
function listPlaceholders(value: unknown): string[] {
  if (typeof value !== "string") return [];
  return [...value.matchAll(PLACEHOLDER)].map((match) => (match[1] ?? "").replace(/\s+/g, ""));
}

interface UsedKey {
  location: string;
  /** The whole key, or the fixed parts of a template. */
  parts: string[];
}

/** Finds the first argument of `t(...)` and the `i18nKey` attributes. */
function listUsedKeys({ path, text }: SourceFile): UsedKey[] {
  const used: UsedKey[] = [];
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const addKey = (node: ts.Node | undefined): void => {
    if (!node) return;
    const location = `${path}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
    if (ts.isStringLiteralLike(node)) {
      used.push({ location, parts: [node.text] });
    } else if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
      used.push({ location, parts });
    } else if (ts.isConditionalExpression(node)) {
      addKey(node.whenTrue);
      addKey(node.whenFalse);
    } else if (ts.isArrayLiteralExpression(node)) {
      node.elements.forEach(addKey);
    } else if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isJsxExpression(node)
    ) {
      addKey(node.expression);
    }
    // The type of any other expression is checked by the compiler.
  };

  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
      if (ts.isIdentifier(name) && name.text === "t") addKey(node.arguments[0]);
    } else if (ts.isJsxAttribute(node) && node.name.getText() === "i18nKey") {
      addKey(node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return used;
}

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
