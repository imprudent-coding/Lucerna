import path from "node:path";
import { build } from "vite";
import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
});

test(
  "the application contains neither the simulated backend nor its sample",
  { timeout: 60_000 },
  async () => {
    // That of the tests would keep what is only for developing.
    vi.stubEnv("NODE_ENV", "production");
    const src = path.resolve(import.meta.dirname, "../src");
    const modules: string[] = [];
    await build({
      root: path.dirname(src),
      configFile: path.join(src, "../vite.config.ts"),
      logLevel: "error",
      build: { write: false },
      plugins: [
        {
          name: "list-modules",
          generateBundle(_, bundle) {
            for (const file of Object.values(bundle)) {
              if (file.type === "chunk") modules.push(...file.moduleIds);
            }
          },
        },
      ],
    });
    const names = modules.map((id) => path.relative(src, id).replaceAll(path.sep, "/"));
    expect(names).toContain("gm/tools/select/index.tsx");
    expect(names).toContain("backend/server-backend.ts");
    expect(names.filter((name) => /^backend\/(memory|dev|sample)/.test(name))).toEqual([]);
  },
);
