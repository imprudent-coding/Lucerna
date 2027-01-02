import { defineConfig } from "@playwright/test";

const isCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: ".",
  // Ignored by Git and by every check.
  outputDir: "../../node_modules/.browser-test",
  // Each test has its own server, and the drawing is done by the processor.
  workers: 1,
  // A step that fails one time out of ten is a defect.
  retries: 0,
  forbidOnly: isCi,
  timeout: 120_000,
  expect: { timeout: 20_000, toPass: { timeout: 20_000 } },
  reporter: isCi ? [["list"], ["github"]] : "list",
  use: {
    actionTimeout: 20_000,
    navigationTimeout: 20_000,
    viewport: { width: 1280, height: 720 },
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
