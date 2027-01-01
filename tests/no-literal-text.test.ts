import path from "node:path";
import { ESLint } from "eslint";
import { expect, test } from "vitest";

const root = path.resolve(import.meta.dirname, "..");

// As in `import-boundaries.test.ts`: the real configuration, with this rule only.
const eslint = new ESLint({
  cwd: root,
  overrideConfig: { languageOptions: { parserOptions: { projectService: false } } },
  ruleFilter: ({ ruleId }) => ruleId === "lucerna/no-literal-text",
});

async function lint(code: string, file = "apps/web/src/App.tsx") {
  const [result] = await eslint.lintText(code, { filePath: path.join(root, file) });
  return result?.messages.map((message) => message.messageId ?? message.message);
}

test.each([
  `const a = <p>Text</p>;`,
  `const a = <>Text</>;`,
  `const a = <p>Già {name}</p>;`,
  `const a = <p>{"Text"}</p>;`,
  "const a = <p>{`Text ${name}`}</p>;",
  `const a = <p>{name + " text"}</p>;`,
  `const a = <p>{open && "Open"}</p>;`,
  `const a = <p>{name ?? "Unknown"}</p>;`,
  `const a = <p>{open ? t("open") : "Closed"}</p>;`,
  `const a = <p>{"Text" as string}</p>;`,
  `const a = <button aria-label="Close" />;`,
  `const a = <button title={"Close"} />;`,
  `const a = <img alt={open ? "Door" : ""} />;`,
  `const a = <input placeholder="Name" />;`,
  `const a = <Field label="Name" />;`,
  `const a = <Notice message="Saved" />;`,
  `const a = <Notice description={failed ? "Not saved" : t("saved")} />;`,
  `const a = <Dialog submitLabel="Save" />;`,
  `const a = <Ui.Field errorMessage={"Too long"} />;`,
  `const a = <Notice children="Saved" />;`,
  `document.title = "Lucerna";`,
  "window.document.title = `Map ${name}`;",
  `document.title += " text";`,
  `document["title"] = "Lucerna";`,
])("reports %s", async (code) => {
  expect(await lint(code)).toEqual(["literal"]);
});

test.each([
  `const a = <p className="intro" id="intro" lang="en" data-status="ok">{t("app.title")}</p>;`,
  `const a = <a href="https://example.org" aria-label={t("app.title")} role="link">{name}</a>;`,
  `const a = <p>{count} / {max} · 5</p>;`,
  `const a = <p>{status === "ok" ? t("a") : t("b")}{" "}</p>;`,
  `const a = <p>{status === "ok" && <b>{name}</b>}</p>;`,
  `const a = <img alt="" />;`,
  `const a = <Notice message={t("saved")} description={text} title="5" hideLabel />;`,
  `const a = <Notice kind="warning" context="map" className="wide" labelId="name" />;`,
  `const a = <meta name="description" content="text" />;`,
  `document.title = t("app.title"); scene.title = "x"; document.body.id = "x";`,
  `const name = "text"; throw new Error("A message for developers");`,
])("accepts %s", async (code) => {
  expect(await lint(code)).toEqual([]);
});

test("applies to the sources of the interface only", async () => {
  const code = `document.title = "Lucerna";`;
  expect(await lint(code, "apps/web/src/page.ts")).toEqual(["literal"]);
  expect(await lint(code, "apps/web/test/page.test.ts")).toEqual([]);
});

test("the current interface passes", async () => {
  const results = await eslint.lintFiles("apps/web/src");
  expect(results.length).toBeGreaterThan(0);
  expect(results.flatMap((result) => result.messages)).toEqual([]);
});
