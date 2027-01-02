import path from "node:path";
import { build } from "vite";
import { expect, test } from "vitest";

const web = path.resolve(import.meta.dirname, "..");

/** Every module that the build reads, even if nothing of it is left, and the files it gives. */
async function buildWith(configFile: string, root: string) {
  const modules: string[] = [];
  const result = await build({
    root: path.join(web, root),
    configFile: path.join(web, configFile),
    logLevel: "error",
    build: { write: false },
    plugins: [
      {
        name: "list-modules",
        buildEnd() {
          for (const id of this.getModuleIds()) {
            modules.push(path.relative(path.join(web, "src"), id).replaceAll(path.sep, "/"));
          }
        },
      },
    ],
  });
  if (!("output" in result)) throw new Error("Expected one build");
  return { modules, files: result.output };
}

test(
  "the application contains no code of the preview and of its demo",
  { timeout: 60_000 },
  async () => {
    const { modules } = await buildWith("vite.config.ts", ".");
    expect(modules).toContain("App.tsx");
    expect(modules.filter((id) => /^(preview|demo)\//.test(id))).toEqual([]);
  },
);

test(
  "the preview has a file for each address and calls no server",
  { timeout: 60_000 },
  async () => {
    const { modules, files } = await buildWith("vite.preview.config.ts", "src/preview");
    expect(modules).toContain("preview/main.tsx");
    expect(modules).toContain("demo/DemoPage.tsx");
    expect(modules).toContain("gm/GmPage.tsx");
    expect(modules).toContain("players/PlayersPage.tsx");
    const server = /^backend\/(server|http|table-connection|dev|sample)/;
    expect(modules.filter((id) => server.test(id))).toEqual([]);

    const pages = files.filter(({ fileName }) => fileName.endsWith(".html"));
    expect(pages.map(({ fileName }) => fileName).sort()).toEqual(["demo/index.html", "index.html"]);
    const names = new Set(files.map(({ fileName }) => `/Lucerna/${fileName}`));
    for (const page of pages) {
      const html = page.type === "asset" ? String(page.source) : "";
      const addresses = [...html.matchAll(/(?:src|href)="(?!data:)([^"]*)"/g)].map(
        ([, url]) => url,
      );
      expect(addresses.length).toBeGreaterThan(0);
      for (const address of addresses) expect(names).toContain(address);
    }
  },
);
