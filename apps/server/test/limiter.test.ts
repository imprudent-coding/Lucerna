import { expect, onTestFinished, test, vi } from "vitest";
import { createLimiter } from "../src/limiter.ts";

function fakeClock() {
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
}

test("allows a few attempts at once, then one at a time", () => {
  fakeClock();
  const limiter = createLimiter({ burst: 3, everyMs: 10_000 });
  expect([1, 2, 3].map(() => limiter.take("a"))).toEqual([0, 0, 0]);
  expect(limiter.take("a")).toBe(10);
  // A refused attempt does not make the wait longer.
  vi.advanceTimersByTime(4_000);
  expect(limiter.take("a")).toBe(6);
  vi.advanceTimersByTime(6_000);
  expect(limiter.take("a")).toBe(0);
  expect(limiter.take("a")).toBe(10);

  vi.advanceTimersByTime(3_600_000);
  expect([1, 2, 3, 4].map(() => limiter.take("a"))).toEqual([0, 0, 0, 10]);
});

test("keys do not affect each other, and an attempt can be taken back", () => {
  fakeClock();
  const limiter = createLimiter({ burst: 1, everyMs: 10_000 });
  expect(limiter.take("a")).toBe(0);
  expect(limiter.take("a")).toBe(10);
  expect(limiter.take("b")).toBe(0);
  limiter.giveBack("a");
  expect(limiter.take("a")).toBe(0);
  expect(limiter.take("a")).toBe(10);
});
