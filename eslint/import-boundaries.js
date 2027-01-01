import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");

/** Workspace package names and the folder each one stands for. */
const workspaces = {
  "@lucerna/web": "apps/web",
  "@lucerna/server": "apps/server",
  "@lucerna/schema": "packages/schema",
  "@lucerna/engine": "packages/engine",
  "@lucerna/table": "packages/table",
};

/**
 * @param {string} target
 * @param {string} folder
 */
const isInside = (target, folder) => target === folder || target.startsWith(`${folder}/`);

/**
 * Turns relative paths and workspace names into a path from the repository root.
 * Other specifiers, such as npm packages, are returned unchanged.
 * @param {string} specifier
 * @param {string} filename
 */
function resolve(specifier, filename) {
  if (specifier.startsWith(".")) {
    return toRepositoryPath(path.resolve(path.dirname(filename), specifier));
  }
  for (const [name, folder] of Object.entries(workspaces)) {
    if (isInside(specifier, name)) return folder + specifier.slice(name.length);
  }
  return specifier;
}

/** @param {string} filename */
const toRepositoryPath = (filename) => path.relative(root, filename).replaceAll(path.sep, "/");

/**
 * @param {string} file
 * @param {string} target
 */
function findViolation(file, target) {
  if (
    (isInside(target, "pixi.js") || target.startsWith("@pixi/")) &&
    !isInside(file, "apps/web/src/rendering")
  ) {
    return "pixi";
  }
  if (isInside(file, "packages") && isInside(target, "apps")) return "packageToApp";
  if (isInside(file, "packages/schema") && isInside(target, "packages/engine")) {
    return "schemaToEngine";
  }
  return undefined;
}

/**
 * A local rule because the core `no-restricted-imports` ignores `import()`.
 * @type {import("eslint").Rule.RuleModule}
 */
export const importBoundaries = {
  meta: {
    type: "problem",
    schema: [],
    messages: {
      pixi: "PixiJS may be imported only in apps/web/src/rendering.",
      packageToApp: "packages/* must not import from apps/*.",
      schemaToEngine: "packages/schema must not import packages/engine.",
    },
  },
  create(context) {
    const file = toRepositoryPath(context.filename);

    /** @param {any} source */
    function check(source) {
      const specifier =
        source?.type === "TemplateLiteral" ? source.quasis[0].value.cooked : source?.value;
      if (typeof specifier !== "string") return;
      const messageId = findViolation(file, resolve(specifier, context.filename));
      if (messageId) context.report({ node: source, messageId });
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      /** @param {any} node */
      TSImportType: (node) => check(node.source),
      /** @param {any} node */
      TSExternalModuleReference: (node) => check(node.expression),
    };
  },
};
