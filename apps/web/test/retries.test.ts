import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { loadBitmap } from "../src/rendering/bitmaps.ts";
import { FinalError, Retries } from "../src/rendering/retries.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const noSignal = new AbortController().signal;
const HOUR = 3_600_000;

test("waits longer after each failure, until it succeeds", async () => {
  const times: number[] = [];
  const begin = Date.now();
  const load = vi.fn(() => {
    times.push((Date.now() - begin) / 1000);
    return times.length < 8 ? Promise.reject(new Error("down")) : Promise.resolve("image");
  });
  const onFailure = vi.fn();
  const result = new Retries().run(load, noSignal, onFailure);
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(await result).toBe("image");
  expect(times).toEqual([0, 1, 3, 7, 15, 30, 45, 60]);
  expect(onFailure).toHaveBeenCalledTimes(7);
});

test("tries at once when asked, and waits little again", async () => {
  const retries = new Retries();
  const load = vi.fn(() => Promise.reject(new Error("down")));
  void retries.run(load, noSignal, () => {});
  await vi.advanceTimersByTimeAsync(8000);
  expect(load).toHaveBeenCalledTimes(4);
  retries.retryNow();
  await vi.advanceTimersByTimeAsync(0);
  expect(load).toHaveBeenCalledTimes(5);
  await vi.advanceTimersByTimeAsync(1000);
  expect(load).toHaveBeenCalledTimes(6);
});

test("an attempt under way when asked is followed by another at once", async () => {
  const retries = new Retries();
  const first = Promise.withResolvers<string>();
  const load = vi.fn(() => Promise.resolve("image")).mockReturnValueOnce(first.promise);
  const result = retries.run(load, noSignal, () => {});
  retries.retryNow();
  first.reject(new Error("down"));
  expect(await result).toBe("image");
});

test("a refused image is not asked for ever, but once more for each return of the connection", async () => {
  const retries = new Retries();
  const load = vi.fn(() => Promise.reject(new FinalError("404")));
  void retries.run(load, noSignal, () => {});
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(load).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
  retries.retryNow();
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(load).toHaveBeenCalledTimes(6);
});

test("an image that is no longer needed is not tried again", async () => {
  const retries = new Retries();
  const gone = new AbortController();
  const load = vi.fn(() => Promise.reject(new Error("down")));
  const result = retries.run(load, gone.signal, () => {});
  const rejected = expect(result).rejects.toThrow("abort");
  await vi.advanceTimersByTimeAsync(0);
  gone.abort();
  await rejected;
  retries.retryNow();
  await vi.advanceTimersByTimeAsync(HOUR);
  expect(load).toHaveBeenCalledOnce();
});

test.each([
  [401, true],
  [404, true],
  [429, false],
  [502, false],
])("the answer %i is final: %s", async (status, isFinal) => {
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status })));
  const error: unknown = await loadBitmap("/x", noSignal).catch((reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  expect(error instanceof FinalError).toBe(isFinal);
});
