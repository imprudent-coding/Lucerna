import type { VttScene } from "@lucerna/schema";
import { cutOpenings, pointInPolygon, type GrayImage } from "../src/index.ts";
import { generateMap } from "../src/mapgen/index.ts";

/** A grid drawn on a picture. Its lines are straight and can be between two pixels. */
export interface DrawnGrid {
  size: number;
  offsetX?: number;
  offsetY?: number;
  /** Width in pixels. */
  width?: number;
  /** How much is added to what is under the lines, in levels. */
  levels: number;
  degrees?: number;
  /** The part of the picture that has it, from 0 to 1. */
  inside?: readonly [left: number, top: number, right: number, bottom: number];
  /** Hexagons with this side, in place of the squares. */
  isHexagonal?: boolean;
}

export interface Drawing {
  seed: number;
  columns?: number;
  rows?: number;
  /** Side of the squares that the map was generated with, which the walls follow. */
  square?: number;
  grid?: DrawnGrid | undefined;
  /** Another one, as for a second floor on the same sheet. */
  secondGrid?: DrawnGrid;
  /** Largest random change of each pixel. */
  noise?: number;
  /** Side of floor tiles with dark joints, indoors only, in squares. */
  tiles?: number;
  /** Quality of a JPEG file, from 1 to 100. */
  jpeg?: number;
}

/** Drawing one takes most of the time. */
const grounds = new Map<string, { width: number; height: number; pixels: Float32Array }>();

/** A picture of a generated map, with its floors, its rock and its walls. */
export function drawMap(drawing: Drawing): GrayImage {
  const { seed, columns = 30, rows = 20, square = 70, noise = 4, tiles, jpeg } = drawing;
  const key = [seed, columns, rows, square, tiles].join();
  let ground = grounds.get(key);
  if (!ground) {
    const { scene } = generateMap({ seed, columns, rows, gridSize: square, lights: 0, wallSegments: 300 }); // prettier-ignore
    const { width, height } = scene.image;
    ground = { width, height, pixels: new Float32Array(width * height) };
    drawGround(ground.pixels, scene, tiles === undefined ? undefined : tiles * square);
    drawWalls(ground.pixels, scene);
    grounds.set(key, ground);
  }
  const { width, height } = ground;
  const pixels = ground.pixels.slice();
  for (const grid of [drawing.grid, drawing.secondGrid]) {
    if (grid) drawGrid(pixels, width, height, grid);
  }
  const image = { width, height, data: new Uint8ClampedArray(width * height) };
  const random = createNoise(seed);
  for (let i = 0; i < pixels.length; i++) {
    image.data[i] = (pixels[i] as number) + (random() - 0.5) * 2 * noise;
  }
  if (jpeg !== undefined) compress(image, jpeg);
  return image;
}

function createNoise(seed: number): () => number {
  let state = seed * 2_654_435_761 + 1;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/** Grass and floors with stains of some pixels, of different brightness. */
function drawGround(
  pixels: Float32Array,
  { image: { width, height }, zones }: VttScene,
  tile: number | undefined,
): void {
  const random = createNoise(7);
  const coarse = Array.from({ length: 4096 }, () => random());
  const stain = (x: number, y: number, side: number) =>
    coarse[(Math.floor(x / side) * 31 + Math.floor(y / side) * 57) & 4095] as number;
  const step = 10;
  const inside = new Uint8Array(Math.ceil(width / step) * Math.ceil(height / step));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const zone = zones.findIndex(({ polygon }) => pointInPolygon([x, y], polygon));
      inside[(y / step) * Math.ceil(width / step) + x / step] = zone + 1;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const zone = inside[Math.floor(y / step) * Math.ceil(width / step) + Math.floor(x / step)];
      let value = zone ? 120 + zone * 15 : 70;
      value += stain(x, y, 23) * 14 + stain(x + 1000, y, 5) * 10;
      if (zone && tile !== undefined && (x % tile < 1 || y % tile < 1)) value -= 25;
      pixels[y * width + x] = value;
    }
  }
}

function drawWalls(pixels: Float32Array, { image, walls, openings, grid }: VttScene): void {
  const half = grid.size * 0.1;
  for (const { ax, ay, bx, by } of cutOpenings(walls, openings).walls) {
    const length = Math.hypot(bx - ax, by - ay);
    for (let along = 0; along <= length; along++) {
      const x = Math.round(ax + ((bx - ax) * along) / length);
      const y = Math.round(ay + ((by - ay) * along) / length);
      for (let v = Math.max(0, y - half); v <= Math.min(image.height - 1, y + half); v++) {
        for (let u = Math.max(0, x - half); u <= Math.min(image.width - 1, x + half); u++) {
          pixels[Math.floor(v) * image.width + Math.floor(u)] = 25;
        }
      }
    }
  }
}

function drawGrid(pixels: Float32Array, width: number, height: number, grid: DrawnGrid): void {
  const { size, offsetX = 0, offsetY = 0, width: thickness = 1, levels, degrees = 0 } = grid;
  const angle = (degrees * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  /** The part of a pixel that a line covers. */
  const cover = (place: number) => {
    const away = Math.abs(place - Math.round(place / size) * size);
    return Math.min(Math.max(thickness / 2 + 0.5 - away, 0), 1, thickness);
  };
  const [left, top, right, bottom] = grid.inside ?? [0, 0, 1, 1];
  for (let y = Math.round(top * height); y < bottom * height; y++) {
    for (let x = Math.round(left * width); x < right * width; x++) {
      const [u, v] = [x + 0.5 - offsetX, y + 0.5 - offsetY];
      const covered = grid.isHexagonal
        ? Math.min(Math.max(thickness / 2 + 0.5 - toHexagon(u, v, size), 0), 1)
        : Math.max(cover(u * cos + v * sin), cover(v * cos - u * sin));
      const i = y * width + x;
      pixels[i] = (pixels[i] as number) + covered * levels;
    }
  }
}

/** The distance from the nearest side of a hexagon. */
function toHexagon(x: number, y: number, side: number): number {
  const [across, down] = [side * 3, side * Math.sqrt(3)];
  const inner = Math.min(
    ...[0, 0.5].map((shift) => {
      const u = x - across * (Math.round(x / across - shift) + shift);
      const v = y - down * (Math.round(y / down - shift) + shift);
      return Math.max(Math.abs(v), (Math.abs(u) * Math.sqrt(3) + Math.abs(v)) / 2);
    }),
  );
  return Math.abs(down / 2 - inner);
}

// prettier-ignore
const QUANTIZATION = [
  16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const WAVES = Array.from({ length: 64 }, (_, i) => {
  const [frequency, place] = [Math.floor(i / 8), i % 8];
  const scale = frequency === 0 ? Math.SQRT1_2 : 1;
  return (scale / 2) * Math.cos(((2 * place + 1) * frequency * Math.PI) / 16);
});

/** Loses what a JPEG file of this quality loses: each block of 8 x 8 pixels is rounded on its own. */
function compress({ width, height, data }: GrayImage, quality: number): void {
  const scale = quality < 50 ? 50 / quality : 2 - quality / 50;
  const steps = QUANTIZATION.map((step) => Math.max(1, Math.round(step * scale)));
  const block = new Float64Array(64);
  const other = new Float64Array(64);
  /** One dimension at a time: each call also turns the block. */
  const transform = (from: Float64Array, to: Float64Array, isInverse: boolean) => {
    for (let row = 0; row < 8; row++) {
      for (let i = 0; i < 8; i++) {
        let sum = 0;
        for (let k = 0; k < 8; k++) {
          const wave = WAVES[isInverse ? k * 8 + i : i * 8 + k] as number;
          sum += (from[row * 8 + k] as number) * wave;
        }
        to[i * 8 + row] = sum;
      }
    }
  };
  for (let top = 0; top + 8 <= height; top += 8) {
    for (let left = 0; left + 8 <= width; left += 8) {
      for (let i = 0; i < 64; i++) {
        block[i] = (data[(top + (i >> 3)) * width + left + (i & 7)] as number) - 128;
      }
      transform(block, other, false);
      transform(other, block, false);
      for (let i = 0; i < 64; i++) {
        const step = steps[i] as number;
        block[i] = Math.round((block[i] as number) / step) * step;
      }
      transform(block, other, true);
      transform(other, block, true);
      for (let i = 0; i < 64; i++) {
        data[(top + (i >> 3)) * width + left + (i & 7)] = (block[i] as number) + 128;
      }
    }
  }
}
