import { expect, test } from "vitest";
import { countSquares, gridFromName, suggestGrid } from "../src/index.ts";

const LARGE = { width: 6600, height: 4000 };

test.each([
  ["Old Mill 33x20.png", LARGE, 200],
  ["old_mill_33x20_night.jpg", LARGE, 200],
  ["Old Mill [33x20].webp", LARGE, 200],
  ["Old Mill (33 x 20) no grid.png", LARGE, 200],
  ["Old-Mill-33×20-v2.png", LARGE, 200],
  ["OLD MILL 33X20.PNG", LARGE, 200],
  ["mill 33 by 20.png", LARGE, 200],
  ["mill33x20.png", LARGE, 200],
  ["2024-05-12 Mill 33x20.png", LARGE, 200],
  ["12. Mill.33x20.png", LARGE, 200],
  ["Mill 33x20 6600x4000.png", LARGE, 200],
  ["Mill 33x20 70px.png", LARGE, 200],
  ["Mill 33x20 (33x20 squares).png", LARGE, 200],
  ["Il mulino 33x20 quadretti.png", LARGE, 200],
  // The image was cut by some pixels.
  ["Mill 33x20.png", { width: 6590, height: 4010 }, 200.1],
  ["Harbour 24x36 in.jpg", { width: 2400, height: 3600 }, 100],
  ["Crypt 70px.png", { width: 2100, height: 1400 }, 70],
  ["Crypt_70x70px_grid.png", { width: 2100, height: 1400 }, 70],
  ["Crypt-140 px per square.png", { width: 4200, height: 2800 }, 140],
  ["Porto 150x100_ft.png", { width: 3000, height: 2000 }, 100],
  ["Porto 150x100-feet.png", { width: 3000, height: 2000 }, 100],
  ["Porto 150x100 (ft).png", { width: 3000, height: 2000 }, 100],
  ["Porto 150x100'.png", { width: 3000, height: 2000 }, 100],
  ["Porto 150x100 piedi.png", { width: 3000, height: 2000 }, 100],
  ["Porto 45x30m.png", { width: 3000, height: 2000 }, 100],
  ["Porto 45x30 metri.png", { width: 3000, height: 2000 }, 100],
  ["Porto 200x200 pixel.png", { width: 6000, height: 4000 }, 200],
  ["Mill 33x20 map.png", LARGE, 200],
  ["Hexed mill 33x20.png", LARGE, 200],
  ["Crypt 1920x1080 64pps.png", { width: 1920, height: 1088 }, 64],
])("%s gives the grid", (name, image, size) => {
  const named = gridFromName(name, image);
  expect(named?.grid.size).toBeCloseTo(size, 0);
  expect(named?.grid).toMatchObject({ offsetX: 0, offsetY: 0 });
});

test.each([
  ["Old Mill.png", LARGE],
  ["Mill 6600x4000.png", LARGE],
  ["Mill 1920x1080.png", { width: 1920, height: 1080 }],
  ["Mill 800x600.png", { width: 800, height: 600 }],
  ["Mill 16x9.png", { width: 1920, height: 1080 }],
  ["Mill 4x3.png", { width: 1600, height: 1200 }],
  ["Mill 2024-05-12.png", LARGE],
  ["20240512_203000.jpg", LARGE],
  ["IMG_3320.jpg", LARGE],
  // Other proportions: the size of another map, or a cut image.
  ["Mill 33x20.png", { width: 4000, height: 4000 }],
  ["Mill 20x33.png", LARGE],
  ["Mill 30x20.png", LARGE],
  // Not squares.
  ["Mill 60x40ft.png", { width: 6000, height: 4000 }],
  ["Mill 60x40 feet.png", { width: 6000, height: 4000 }],
  ["Mill 60'x40'.png", { width: 6000, height: 4000 }],
  ["Mill 60x40 m.png", { width: 6000, height: 4000 }],
  ["Mill 30x20cm.png", { width: 6000, height: 4000 }],
  ["Porto 150x100 yards.png", { width: 3000, height: 2000 }],
  ["Porto 150x100_centimetri.png", { width: 3000, height: 2000 }],
  ["Porto 150x100 pixels.png", { width: 3000, height: 2000 }],
  ["Porto 152x101 ft.png", { width: 3040, height: 2020 }],
  ["Porto 33x20 esagoni.png", LARGE],
  ["Porto 33x20 hex.png", LARGE],
  ["Porto hexagonal 100px.png", LARGE],
  ["Mill 33x20x10.png", LARGE],
  ["Mill 33x20.5.png", LARGE],
  // Two sizes that both fit.
  ["Mill 33x20 or 66x40.png", LARGE],
  // Made smaller after it was named, or not about the squares.
  ["Crypt 70px.png", { width: 1500, height: 1000 }],
  ["Crypt 300px wide.png", { width: 1400, height: 1000 }],
  ["Crypt 72dpi.png", { width: 2160, height: 1440 }],
  ["", LARGE],
])("%s says nothing", (name, image) => {
  expect(gridFromName(name, image)).toBeNull();
});

test("the drawing corrects the name, except for the tiles of a floor", () => {
  const named = gridFromName("Mill 33x20.png", LARGE);
  const found = (size: number) => ({ grid: { size, offsetX: 12, offsetY: 7 }, confidence: 0.9 });
  const exact = found(199.2);
  expect(suggestGrid(named, exact)).toEqual({ grid: exact.grid, source: "name" });
  for (const tiles of [100, 66.7, 50]) {
    expect(suggestGrid(named, found(tiles))).toEqual({ grid: named?.grid, source: "name" });
  }
  // A border that the name does not count, and another unit.
  for (const size of [190, 140, 40, 400, 1000]) {
    expect(suggestGrid(named, found(size))).toEqual({ grid: found(size).grid, source: "drawing" });
  }
  expect(suggestGrid(named, null)).toEqual({ grid: named?.grid, source: "name" });
  expect(suggestGrid(null, exact)).toEqual({ grid: exact.grid, source: "drawing" });
  expect(suggestGrid(null, null)).toBeNull();
});

test("the drawing wins over the pixels of a name", () => {
  const named = gridFromName("Porto 200x200 pixel.png", { width: 6000, height: 4000 });
  const found = { grid: { size: 100, offsetX: 3, offsetY: 4 }, confidence: 0.9 };
  expect(suggestGrid(named, found)).toEqual({ grid: found.grid, source: "drawing" });
  expect(suggestGrid(named, null)).toEqual({ grid: named?.grid, source: "name" });
});

test("the squares cut by half at the border count", () => {
  expect(countSquares(LARGE, { size: 200, offsetX: 50, offsetY: 0 })).toEqual({ columns: 33, rows: 20 }); // prettier-ignore
  expect(countSquares({ width: 1030, height: 960 }, { size: 100, offsetX: 0, offsetY: 0 })).toEqual({ columns: 10, rows: 10 }); // prettier-ignore
  expect(countSquares({ width: 1, height: 9 }, { size: 8, offsetX: 0, offsetY: 0 })).toEqual({ columns: 1, rows: 1 }); // prettier-ignore
});
