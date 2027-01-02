import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { importBoundaries } from "./eslint/import-boundaries.js";
import { noLiteralText } from "./eslint/no-literal-text.js";

export default defineConfig(
  globalIgnores([
    "**/dist/",
    "**/dist-preview/",
    "**/coverage/",
    "data/",
    "apps/server/data/",
    ".claude/",
  ]),
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    plugins: {
      lucerna: {
        rules: { "import-boundaries": importBoundaries, "no-literal-text": noLiteralText },
      },
    },
    rules: { "lucerna/import-boundaries": "error" },
  },
  {
    files: ["**/*.js"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ["tests/browser/**/*.ts"],
    // Playwright reads there which fixtures a fixture needs: none.
    rules: { "no-empty-pattern": ["error", { allowObjectPatternsAsParameters: true }] },
  },
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
    rules: { "lucerna/no-literal-text": "error" },
  },
);
