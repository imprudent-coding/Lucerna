import path from "node:path";
import { ESLint } from "eslint";
import { expect, test } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

// The real configuration, without the type information that files which do not
// exist cannot have, and therefore with this one rule only.
const eslint = new ESLint({
  cwd: root,
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === "lucerna/import-boundaries",
});

async function lint(file: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return result?.messages.map((message) => message.messageId ?? message.message);
}

test.each([
  ["apps/web/src/App.tsx", `import { Application } from "pixi.js";`, "pixi"],
  ["apps/web/src/App.tsx", `import type { Application } from "pixi.js";`, "pixi"],
  ["apps/web/src/App.tsx", `import "pixi.js/unsafe-eval";`, "pixi"],
  ["apps/web/src/App.tsx", `export * from "@pixi/react";`, "pixi"],
  ["apps/web/src/App.tsx", `export { Application } from "pixi.js";`, "pixi"],
  ["apps/web/src/App.tsx", `await import("pixi.js");`, "pixi"],
  ["apps/web/src/App.tsx", "await import(`pixi.js`);", "pixi"],
  ["apps/web/src/App.tsx", `type A = import("pixi.js").Application;`, "pixi"],
  ["apps/web/src/App.tsx", `import pixi = require("pixi.js");`, "pixi"],
  ["apps/web/src/rendering-other/a.ts", `import "pixi.js";`, "pixi"],
  ["apps/server/src/main.ts", `import "pixi.js";`, "pixi"],
  ["packages/engine/src/index.ts", `import "@pixi/math";`, "pixi"],
  ["packages/engine/src/index.ts", `import "@lucerna/server";`, "packageToApp"],
  ["packages/engine/src/index.ts", `import "../../../apps/web/src/App.tsx";`, "packageToApp"],
  ["packages/schema/test/a.test.ts", `import "@lucerna/web";`, "packageToApp"],
  ["packages/table/src/index.ts", `import "@lucerna/server";`, "packageToApp"],
  ["packages/schema/src/index.ts", `import "@lucerna/engine";`, "schemaToEngine"],
  ["packages/schema/src/index.ts", `import "../../engine/src/index.ts";`, "schemaToEngine"],
])("%s rejects %s", async (file, code, expected) => {
  expect(await lint(file, code)).toEqual([expected]);
});

test.each([
  ["apps/web/src/rendering/stage.ts", `import "pixi.js"; import "@pixi/react";`],
  ["apps/web/src/App.tsx", `import "@lucerna/schema"; import "@lucerna/engine";`],
  ["apps/server/src/main.ts", `import "@lucerna/schema"; import "@lucerna/engine";`],
  ["packages/engine/src/index.ts", `import "@lucerna/schema"; import "./light.ts";`],
  ["packages/table/src/index.ts", `import "@lucerna/schema";`],
  ["packages/schema/src/index.ts", `import "./scene.ts";`],
])("%s accepts %s", async (file, code) => {
  expect(await lint(file, code)).toEqual([]);
});
