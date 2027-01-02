import { expect, type Page } from "@playwright/test";
import sharp from "sharp";
import type { Place, Square, TestMap } from "./images.ts";

/** How far a token can be from its place, in pixels of the page. */
const MAX_DISTANCE = 2;
/** Diameter of the picture of a token inside its ring, in squares. */
const DIAMETER = { min: 0.68, max: 0.92 };
/** Mean difference between a map and its drawing, in levels from 0 to 255. */
const MAX_DIFFERENCE = 6;

interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface Disc {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Where the map is on the page, when it is shown whole. */
async function placeOfMap(page: Page, map: TestMap): Promise<Area & { scale: number }> {
  const space = await page.locator(".scene-map-canvas").boundingBox();
  if (!space) throw new Error("The page shows no map");
  const scale = Math.min(space.width / map.width, space.height / map.height);
  const [width, height] = [map.width * scale, map.height * scale];
  const x = space.x + (space.width - width) / 2;
  const y = space.y + (space.height - height) / 2;
  return { x, y, width, height, scale };
}

/**
 * The point of the page over a square of the map, which must be shown whole. `aside` is the distance
 * from the center of the square, in squares.
 */
export async function pointOf(
  page: Page,
  map: TestMap,
  { column, row }: Square,
  aside = 0,
): Promise<{ x: number; y: number }> {
  const { x, y, scale } = await placeOfMap(page, map);
  const along = (count: number) => (map.border + (count - 0.5 + aside) * map.squareSize) * scale;
  return { x: x + along(column), y: y + along(row) };
}

/** The point of the page over a place of the map, which must be shown whole. */
export async function pointAt(
  page: Page,
  map: TestMap,
  place: Place,
): Promise<{ x: number; y: number }> {
  const { x, y, scale } = await placeOfMap(page, map);
  const along = (count: number) => (map.border + count * map.squareSize) * scale;
  return { x: x + along(place[0]), y: y + along(place[1]) };
}

/** What is drawn now, without transparency. */
async function photograph(page: Page, { x, y, width, height }: Area) {
  const clip = { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width), height: Math.floor(height) }; // prettier-ignore
  return sharp(await page.screenshot({ clip })).removeAlpha();
}

/** The box around all the vivid pixels with a color near `hue`, in pixels of the page. */
async function findDisc(page: Page, map: TestMap, hue: number): Promise<Disc | null> {
  const place = await placeOfMap(page, map);
  const image = await photograph(page, place);
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < data.length; i += info.channels) {
    if (!isNear(data.subarray(i, i + 3), hue)) continue;
    const pixel = i / info.channels;
    const [x, y] = [pixel % info.width, Math.floor(pixel / info.width)];
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  if (left === Infinity) return null;
  return {
    x: Math.ceil(place.x) + (left + right) / 2,
    y: Math.ceil(place.y) + (top + bottom) / 2,
    width: right - left,
    height: bottom - top,
  };
}

/** A hidden token, half transparent over the map, still counts. */
function isNear([red = 0, green = 0, blue = 0]: Uint8Array, hue: number): boolean {
  const max = Math.max(red, green, blue);
  const range = max - Math.min(red, green, blue);
  if (max < 80 || range < 0.45 * max) return false;
  const sector =
    max === red
      ? (green - blue) / range
      : max === green
        ? 2 + (blue - red) / range
        : 4 + (red - green) / range;
  const distance = Math.abs(((sector * 60 - hue + 540) % 360) - 180);
  return distance < 20;
}

/** Waits until the token with the picture of this color is drawn once, in the square, one square wide. */
export async function expectTokenAt(
  page: Page,
  map: TestMap,
  hue: number,
  square: Square,
): Promise<void> {
  await expect(async () => {
    const disc = await findDisc(page, map, hue);
    if (!disc) throw new Error(`No token with the color ${hue} is drawn`);
    const place = await pointOf(page, map, square);
    expect(Math.abs(disc.x - place.x), "distance across").toBeLessThan(MAX_DISTANCE);
    expect(Math.abs(disc.y - place.y), "distance down").toBeLessThan(MAX_DISTANCE);
    const side = (await placeOfMap(page, map)).scale * map.squareSize;
    for (const length of [disc.width, disc.height]) {
      expect(length / side, "diameter in squares").toBeGreaterThan(DIAMETER.min);
      expect(length / side, "diameter in squares").toBeLessThan(DIAMETER.max);
    }
  }).toPass();
}

/** At once: first wait for something that the page draws later. */
export async function expectNoToken(page: Page, map: TestMap, hue: number): Promise<void> {
  expect(await findDisc(page, map, hue), `token with the color ${hue}`).toBeNull();
}

/** Waits until the image of the map is drawn whole. Tokens and grid make only a small difference. */
export async function expectMap(page: Page, map: TestMap): Promise<void> {
  await expect(async () => {
    expect(await differenceFrom(page, map), "difference from the map").toBeLessThan(MAX_DIFFERENCE);
  }).toPass();
}

/** At once. It shows that `expectMap` can tell two maps of the same size apart. */
export async function expectNotMap(page: Page, map: TestMap): Promise<void> {
  const difference = await differenceFrom(page, map);
  expect(difference, "difference from another map").toBeGreaterThan(MAX_DIFFERENCE);
}

async function differenceFrom(page: Page, map: TestMap): Promise<number> {
  const size = { width: map.columns * 4, height: map.rows * 4, fit: "fill" } as const;
  // Without the edges, where the GM screen has its border and its messages.
  const [left, top] = [Math.round(map.columns * 0.4), Math.round(map.rows * 0.4)];
  const middle = { left, top, width: size.width - 2 * left, height: size.height - 2 * top };
  const wanted = await sharp(map.file.buffer)
    .removeAlpha()
    .resize(size)
    .extract(middle)
    .raw()
    .toBuffer();
  const image = await photograph(page, await placeOfMap(page, map));
  const drawn = await image.resize(size).extract(middle).raw().toBuffer();
  expect(drawn.length).toBe(wanted.length);
  const sum = wanted.reduce((total, level, i) => total + Math.abs(level - (drawn[i] ?? 0)), 0);

  return sum / wanted.length;
}

/** The map as it is drawn, with what is on it. */
export interface Picture {
  readonly data: Buffer;
  readonly width: number;
  readonly height: number;
}

async function takePicture(page: Page, map: TestMap): Promise<Picture> {
  const { x, y, width, height } = await placeOfMap(page, map);
  const clip = { x: Math.ceil(x), y: Math.ceil(y), width: Math.floor(width) - 1, height: Math.floor(height) - 1 }; // prettier-ignore
  const image = sharp(await page.screenshot({ clip })).removeAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

const isSame = (a: Picture, b: Picture) => a.data.equals(b.data);

/** Waits until the map is drawn in another way, if `last` is given, and no longer changes. */
export async function pictureOf(page: Page, map: TestMap, last?: Picture): Promise<Picture> {
  // A message could be over the map, and go away later.
  await expect(page.locator(".notification")).toHaveCount(0);
  let picture = await takePicture(page, map);
  await expect(async () => {
    const before = picture;
    picture = await takePicture(page, map);
    expect(isSame(before, picture), "the map is still").toBe(true);
    if (last) expect(isSame(last, picture), "the map is as before").toBe(false);
  }).toPass();
  return picture;
}

/** Light computed again can round a pixel at its border in another way. In levels from 0 to 255. */
const ROUNDING = 2;

const isAlike = (a: Picture, b: Picture) =>
  a.data.length === b.data.length &&
  a.data.every((level, i) => Math.abs(level - (b.data[i] ?? 0)) <= ROUNDING);

/** Waits until every pixel of the map is as in a picture. */
export async function expectPicture(
  page: Page,
  map: TestMap,
  wanted: Picture,
  what: string,
): Promise<void> {
  await expect(async () => {
    expect(isAlike(await takePicture(page, map), wanted), what).toBe(true);
  }).toPass();
}

/** Mean of the levels, from 0 to 255, in a rectangle between two places. */
export function brightnessOf(picture: Picture, map: TestMap, from: Place, to: Place): number {
  const pixel = ([x, y]: Place) => [
    Math.round(((map.border + x * map.squareSize) / map.width) * picture.width),
    Math.round(((map.border + y * map.squareSize) / map.height) * picture.height),
  ] as const; // prettier-ignore
  const [[left, top], [right, bottom]] = [pixel(from), pixel(to)];
  let sum = 0;
  for (let y = top; y < bottom; y++) {
    const row = picture.data.subarray((y * picture.width + left) * 3, (y * picture.width + right) * 3); // prettier-ignore
    for (const level of row) sum += level;
  }
  return sum / ((right - left) * (bottom - top) * 3);
}

/** The line of a wall in the editor. */
const WALL = [95, 208, 245] as const;

/** At once: which of these places have the line of a wall, within a pixel. */
export function placesOnWalls(
  picture: Picture,
  map: TestMap,
  places: readonly Place[],
): readonly Place[] {
  return places.filter(([x, y]) => {
    const column = Math.round(((map.border + x * map.squareSize) / map.width) * picture.width);
    const row = Math.round(((map.border + y * map.squareSize) / map.height) * picture.height);
    return [-1, 0, 1].some((dy) =>
      [-1, 0, 1].some((dx) => {
        const start = ((row + dy) * picture.width + column + dx) * 3;
        return WALL.every((level, i) => Math.abs((picture.data[start + i] ?? 0) - level) < 24);
      }),
    );
  });
}
