import { expect, test } from "vitest";
import { isOnWall, listSegments, type Opening, type Point } from "../src/index.ts";

const opening: Opening = { id: "o", type: "window", from: [50, 0], to: [100, 0] };
const isOn = (...walls: [number, number][]) =>
  isOnWall(
    opening,
    listSegments(walls.map(([a, b], i) => ({ id: `${i}`, points: [[a, 0], [b, 0]] as Point[] }))), // prettier-ignore
  );

test.each<[string, [number, number][], boolean]>([
  ["a wall", [[0, 200]], true],
  ["a wall a little shorter", [[51.5, 98.5]], true],
  ["a wall a little shorter, with others just beyond both ends", [[0, 48.5], [51.5, 98.5], [101.5, 200]], true],
  ["two walls that almost meet", [[0, 70], [71.5, 200]], true],
  ["two walls with a gap", [[0, 70], [73, 200]], false],
  ["a wall that is too short, with another just beyond the end", [[0, 97], [101.5, 200]], false],
  ["only what is beyond the end", [[101.5, 200]], false],
])("an opening and %s", (_, walls, expected) => {
  expect(isOn(...walls)).toBe(expected);
}); // prettier-ignore
