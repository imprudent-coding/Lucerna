import { expect, test } from "vitest";
import { FogQueue } from "../src/rendering/fog-queue.ts";
import type { MapFog } from "../src/rendering/map-view.ts";

const fog = (basis: object): MapFog => ({ views: [], cells: null, basis });
const room = {};

test("the first fog is there at once", () => {
  const queue = new FogQueue();
  const first = fog(room);
  queue.set(first, 0, 200);
  expect(queue.at(0)).toBe(first);
  expect(queue.due).toBeNull();
});

test("what a token sees from its new place waits until it arrives, also if it never stops", () => {
  const queue = new FogQueue();
  const [a, b, c] = [fog(room), fog(room), fog(room)];
  queue.set(a, 0, 200);
  queue.set(b, 1000, 200);
  queue.set(c, 1150, 200);
  queue.set(c, 1180, 200);
  expect(queue.at(1199)).toBe(a);
  expect(queue.at(1200)).toBe(b);
  expect(queue.due).toBe(1350);
  expect(queue.at(1349)).toBe(b);
  expect(queue.at(1350)).toBe(c);
  expect(queue.due).toBeNull();
});

test("any other change is there at once, and nothing older comes back", () => {
  const queue = new FogQueue();
  queue.set(fog(room), 0, 200);
  queue.set(fog(room), 1000, 200);
  const covered = fog({});
  queue.set(covered, 1100, 200);
  expect(queue.at(1100)).toBe(covered);
  expect(queue.at(5000)).toBe(covered);

  const next = fog(covered.basis);
  queue.set(next, 6000, 0);
  expect(queue.at(6000)).toBe(next);
  queue.set(null, 6000, 200);
  expect(queue.at(6000)).toBeNull();
  queue.set(covered, 6000, 200);
  expect(queue.at(6000)).toBe(covered);
});
