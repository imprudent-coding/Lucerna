import { describe, expect, test } from "vitest";
import { findGrid, type FoundGrid, type GrayImage } from "../src/index.ts";
import { drawMap, type Drawing, type DrawnGrid } from "./draw-map.ts";

/** In pixels, from a line that is found to the one that is drawn, at the far end of the map. */
function errorOf({ grid }: FoundGrid, drawn: DrawnGrid, { width, height }: GrayImage): number {
  const errors = [
    [width, grid.offsetX, drawn.offsetX],
    [height, grid.offsetY, drawn.offsetY],
  ] as const;
  return Math.max(
    ...errors.flatMap(([length, found, offset = 0]) =>
      [0, Math.floor(length / drawn.size) - 1].map((index) => {
        const place = (offset + index * drawn.size - found) / grid.size;
        return Math.abs(place - Math.round(place)) * grid.size;
      }),
    ),
    Math.abs(grid.size - drawn.size),
  );
}

const SEEDS = [1, 2, 3];

/** What is found in the same drawing on three maps. `right` is within a pixel, everywhere. */
function countAnswers(drawing: Omit<Drawing, "seed">) {
  const answers = { right: 0, wrong: 0, nothing: 0 };
  for (const seed of SEEDS) {
    const image = drawMap({ seed, ...drawing });
    const found = findGrid(image);
    if (!found) answers.nothing++;
    else if (drawing.grid && errorOf(found, drawing.grid, image) <= 1) answers.right++;
    else answers.wrong++;
  }
  return answers;
}

const ALWAYS = { right: 3, wrong: 0, nothing: 0 };
const NEVER = { right: 0, wrong: 0, nothing: 3 };
const line = (size: number, levels: number, other: Partial<DrawnGrid> = {}): DrawnGrid => ({
  size,
  levels,
  ...other,
});

describe("a drawn grid is found within a pixel over the whole map", () => {
  test.each<[string, Omit<Drawing, "seed">]>([
    ["dark", { grid: line(50, -40) }],
    ["light", { grid: line(50, 40) }],
    ["faint and dark", { grid: line(50, -6) }],
    ["faint and light", { grid: line(50, 6) }],
    ["of a fraction of a pixel", { grid: line(51.43, -30) }],
    ["moved", { grid: line(50, -20, { offsetX: 21, offsetY: 33.5, width: 2 }) }],
    ["not followed by the walls", { grid: line(67.3, -20, { offsetX: 9 }) }],
    ["of thick lines", { square: 100, grid: line(100, -30, { offsetX: 40, width: 7 }) }],
    ["of small squares", { square: 24, grid: line(24, -25) }],
    ["inside a border", { grid: line(50, -20, { offsetX: 12, inside: [0.04, 0.06, 0.96, 0.94] }) }],
    ["over the tiles of the floors", { tiles: 0.7, grid: line(50, -40) }],
    ["in a JPEG", { jpeg: 50, grid: line(50, -20) }],
    ["in a bad JPEG", { jpeg: 20, grid: line(46.6, -20) }],
    ["turned by almost nothing", { grid: line(50, -40, { degrees: 0.02 }) }],
  ])("%s", { timeout: 30_000 }, (_, drawing) => {
    expect(countAnswers({ square: 50, ...drawing })).toEqual(ALWAYS);
  });
});

describe("nothing is said without a grid that can be trusted", () => {
  test.each<[string, Omit<Drawing, "seed">]>([
    ["no grid, with walls that follow one", {}],
    ["no grid and much noise", { noise: 25 }],
    ["the blocks of a JPEG", { square: 48, jpeg: 20 }],
    ["a turned grid, which no straight one can follow", { grid: line(50, -40, { degrees: 0.5 }) }],
    ["a grid lost in the noise", { noise: 20, grid: line(50, -4) }],
    ["the tiles of the floors", { tiles: 0.5 }],
    ["hexagons", { grid: line(50, -40, { isHexagonal: true }) }],
  ])("%s", { timeout: 30_000 }, (_, drawing) => {
    expect(countAnswers({ square: 50, ...drawing })).toEqual(NEVER);
  });

  const width = 1200;
  const height = 800;
  const paint = (colorAt: (x: number, y: number) => number): GrayImage => ({
    width,
    height,
    data: Uint8Array.from({ length: width * height }, (_, i) =>
      colorAt(i % width, Math.floor(i / width)),
    ),
  });
  test.each<[string, GrayImage]>([
    ["one color", paint(() => 90)],
    ["bricks", paint((x, y) => (y % 30 === 0 || (x + (Math.floor(y / 30) % 2) * 30) % 60 === 0 ? 50 : 120))], // prettier-ignore
    ["planks", paint((_, y) => (y % 40 === 0 ? 50 : 120))],
    ["a chessboard, which has no lines", paint((x, y) => ((Math.floor(x / 50) + Math.floor(y / 50)) % 2) * 60 + 60)], // prettier-ignore
    ["a tiny image", { width: 3, height: 2, data: new Uint8Array(6) }],
  ])("%s", (_, image) => {
    expect(findGrid(image)).toBeNull();
  });
});

test("tiles smaller than the squares are not taken for the grid", { timeout: 30_000 }, () => {
  const { wrong } = countAnswers({ square: 50, tiles: 0.7, grid: line(50, -25) });
  expect(wrong).toBe(0);
  expect(countAnswers({ square: 50, tiles: 0.5, grid: line(50, -8) }).wrong).toBe(0);
});

describe("two floors on one sheet, with equal squares in different places", () => {
  const above = [0, 0, 1, 0.5] as const;
  const below = [0, 0.5, 1, 1] as const;
  const left = [0, 0, 0.6, 1] as const;
  const right = [0.6, 0, 1, 1] as const;
  test.each([
    ["one above the other", above, below, 50, 0, 21],
    ["with larger and light squares", above, below, 67.3, 0, 30],
    ["moved by little", above, below, 50, 0, 6],
    ["moved in both directions", above, below, 50, 18, 25],
    ["side by side", left, right, 50, 17, 0],
    ["side by side, moved by very little", left, right, 50, 2.5, 0],
  ])("%s", { timeout: 30_000 }, (_, inside, other, size, offsetX, offsetY) => {
    for (const levels of [-25, 25]) {
      const drawing = {
        square: 50,
        grid: line(size, levels, { offsetX: 4, offsetY: 7, width: 2, inside }),
        secondGrid: line(size, levels, { offsetX: 4 + offsetX, offsetY: 7 + offsetY, width: 2, inside: other }), // prettier-ignore
      };
      expect(countAnswers(drawing)).toEqual(NEVER);
    }
  });
});
