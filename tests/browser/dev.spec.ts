import path from "node:path";
import { expect, test } from "@playwright/test";
import { createServer } from "vite";

const WEB = path.resolve(import.meta.dirname, "../../apps/web");

// The build does not have the code that Vite adds to each file only here.
test("`pnpm dev` shows the sample data at `/?sample`", async ({ page }) => {
  const server = await createServer({
    root: WEB,
    configFile: path.join(WEB, "vite.config.ts"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0 },
  });
  try {
    await server.listen();
    const [address] = server.resolvedUrls?.local ?? [];
    await page.goto(`${address}?sample`);
    await page.getByRole("link", { name: "The sunken road" }).click();
    await expect(page.getByRole("heading", { name: "The sunken road", level: 1 })).toBeVisible();
  } finally {
    await server.close();
  }
});
