/** Attributes that the user reads, or hears from a screen reader. */
const TEXT_ATTRIBUTES = new Set([
  "alt",
  "aria-braillelabel",
  "aria-brailleroledescription",
  "aria-description",
  "aria-label",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "label",
  "placeholder",
  "title",
]);

/** Last words of the names that components give to a prop with a text, such as `errorMessage`. */
const TEXT_PROP_WORDS = new Set([
  "caption",
  "children",
  "description",
  "heading",
  "hint",
  "label",
  "legend",
  "message",
  "placeholder",
  "subtitle",
  "summary",
  "text",
  "title",
  "tooltip",
]);

/** @param {unknown} text */
const hasLetters = (text) => typeof text === "string" && /\p{L}/u.test(text);

/**
 * Lists the literal texts that an expression can give. It does not enter calls, so the keys in
 * `t("key")` are not texts.
 * @param {any} node
 * @returns {any[]}
 */
function findTexts(node) {
  switch (node?.type) {
    case "Literal":
      return hasLetters(node.value) ? [node] : [];
    case "TemplateLiteral":
      return node.quasis.some((/** @type {any} */ quasi) => hasLetters(quasi.value.cooked))
        ? [node]
        : node.expressions.flatMap(findTexts);
    case "ConditionalExpression":
      return [node.consequent, node.alternate].flatMap(findTexts);
    case "LogicalExpression":
      return [node.left, node.right].flatMap(findTexts);
    case "BinaryExpression":
      return node.operator === "+" ? [node.left, node.right].flatMap(findTexts) : [];
    case "JSXExpressionContainer":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
      return findTexts(node.expression);
    default:
      return [];
  }
}

/**
 * Whether the user reads an attribute. What a component does with its props is not known here, so
 * their names decide.
 * @param {any} node
 */
function isTextAttribute({ name: { name }, parent }) {
  if (TEXT_ATTRIBUTES.has(name)) return true;
  const element = parent.name;
  const isComponent = element.type !== "JSXIdentifier" || /^[A-Z]/.test(element.name);
  const lastWord = /[A-Z]?[a-z]+$/.exec(name)?.[0].toLowerCase();
  return isComponent && lastWord !== undefined && TEXT_PROP_WORDS.has(lastWord);
}

/** @param {any} node */
const propertyName = (node) => (node.computed ? node.property.value : node.property.name);

/**
 * Matches `document.title`, also after `window.`.
 * @param {any} node
 */
function isDocumentTitle(node) {
  if (node.type !== "MemberExpression" || propertyName(node) !== "title") return false;
  const { object } = node;
  return object.type === "MemberExpression"
    ? propertyName(object) === "document"
    : object.name === "document";
}

/**
 * Interface text lives in the translation files. This looks only at the places where a text
 * reaches the user, so that class names, URLs and other technical strings need no exception.
 * @type {import("eslint").Rule.RuleModule}
 */
export const noLiteralText = {
  meta: {
    type: "problem",
    schema: [],
    messages: { literal: "Interface text belongs in the translation files: use t()." },
  },
  create(context) {
    /** @param {any} node */
    const check = (node) => {
      for (const text of findTexts(node)) context.report({ node: text, messageId: "literal" });
    };

    return {
      /** @param {any} node */
      JSXText(node) {
        if (hasLetters(node.value)) context.report({ node, messageId: "literal" });
      },
      "JSXElement > JSXExpressionContainer": check,
      "JSXFragment > JSXExpressionContainer": check,
      /** @param {any} node */
      JSXAttribute(node) {
        if (isTextAttribute(node)) check(node.value);
      },
      AssignmentExpression(node) {
        if (isDocumentTitle(node.left)) check(node.right);
      },
    };
  },
};
