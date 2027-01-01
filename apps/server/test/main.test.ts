import { expect, test, vi } from "vitest";

test("the entry point loads the shared packages", async () => {
  const log = vi.spyOn(console, "log").mockReturnValue();
  await import("../src/main.ts");
  expect(log).toHaveBeenCalledWith("Lucerna server, scene format vtt-scene");
});
