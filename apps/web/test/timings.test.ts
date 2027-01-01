import { expect, test } from "vitest";
import { summarize, Timings } from "../src/demo/timings.ts";

test("the summary has the median, the 95th percentile and the maximum", () => {
  const times = Array.from({ length: 100 }, (_, i) => 100 - i);
  expect(summarize(times)).toEqual({ median: 50, p95: 95, max: 100 });
  expect(summarize([7])).toEqual({ median: 7, p95: 7, max: 7 });
  expect(summarize([])).toBeNull();
});

test("only the last updates count, and measures do not pile up", () => {
  const timings = new Timings();
  timings.add("engine", 0, 999, "move");
  for (let i = 0; i < 120; i++) timings.add("engine", 10, 12, "move");
  expect(timings.summarize("engine")).toEqual({ median: 2, p95: 2, max: 2 });
  expect(timings.summarize("frame")).toBeNull();
  expect(performance.getEntriesByType("measure")).toEqual([]);
});
