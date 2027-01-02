import type { Grid } from "@lucerna/schema";

/** One byte of brightness for each pixel, row after row. */
export interface GrayImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

export interface FoundGrid {
  readonly grid: Grid;
  /** From 0 to 1: the part that can be seen of the lines that the grid should have. */
  readonly confidence: number;
}

/** Side of a square, in pixels. */
const MIN_SIZE = 16;
const MAX_SIZE = 400;
/** In each direction. With fewer, equal distances can be a coincidence. */
const MIN_LINES = 5;
/** Distances at which a point is compared with what is around it, for thin lines and for thick ones. */
const REACHES = [2, 6, 14] as const;
/** In levels of brightness: a wall counts as much as a faint line, and the many points decide. */
const CLIP = 6;
/** The image is cut in this many bands, and each one must see the lines in the same place. */
const BANDS = 6;
/** More points of a line than these say nothing new. */
const MAX_SAMPLES = 2_000;
/** How much a line stands out from its band, in deviations. */
const SEEN = 3.5;
/** So that one strong line does not count more than the others. */
const MAX_DEVIATIONS = 8;
/** In levels. Less than this is nothing, even on a flat color. */
const MIN_DEVIATION = 0.1;
/** Distances between lines to try, from the most likely. */
const MAX_CANDIDATES = 24;
/** How far from its place a line is searched, in pixels, if it is thin. */
const SLACK = 2;
/** Farther from it, what is found is not part of the grid. */
const MAX_ERROR = 1.25;
const MIN_CONFIDENCE = 0.8;
/**
 * Squares can be a few together of the real ones, and the tiles of a floor can look like squares. Then
 * some lines are stronger, or are seen in more places, than those between them. The joints of bricks are
 * weaker in one direction.
 */
const MAX_PARTS = 5;
const MAX_STRENGTH_RATIO = 1.5;
const MAX_COVERAGE_DIFFERENCE = 0.15;
const MAX_COVERAGE_BETWEEN = 0.5;
/** How far from the grid another line starts, in pixels. */
const NEAR = 6;
/** Compared with the lines of the grid, over a part of the image. */
const OTHER_STRENGTH = 1.2;
const PARTS = 4;
/** Largest mean distance of a third of the lines from their places, in pixels. */
const MAX_SHIFT = 0.5;

/** What one direction shows at each pixel: how much the whole column, or row, looks like a line. */
interface Axis {
  readonly length: number;
  /** The thickest lines that it shows. */
  readonly reach: number;
  /** In deviations, for each band. */
  readonly bands: readonly Float32Array[];
  readonly all: Float32Array;
  /** In levels, for the whole image. */
  readonly strength: Float32Array;
}

interface StrongGrid extends FoundGrid {
  /** Of its lines, in levels. */
  readonly strength: number;
}

interface Lines {
  readonly size: number;
  /** One for each axis, from 0 to `size`. */
  readonly offsets: readonly number[];
}

/**
 * Finds the grid drawn on a map: straight lines at the same distance over the whole image, in both
 * directions, all darker or all lighter than what they cross. Null if it is not sure. The edge between
 * two areas is not a line.
 */
export function findGrid(image: GrayImage): FoundGrid | null {
  const views = REACHES.flatMap((reach) => {
    const profiles = project(image, reach);
    return [-1, 1].map((sign) => ({
      sign,
      axes: profiles.map((bands) => toAxis(bands, sign, reach)),
    }));
  });
  let best: (StrongGrid & { sign: number }) | null = null;
  for (const { sign, axes } of views) {
    const grid = findLines(axes);
    // The borders of a thick line are faint lines too. Of two alike, the first is more exact.
    const least = (best?.strength ?? 0) * (best?.sign === sign ? 1.25 : 1);
    if (grid && grid.strength > least) best = { ...grid, sign };
  }
  if (!best || hasOtherLines(views, best)) return null;
  return { grid: best.grid, confidence: best.confidence };
}

/**
 * In a part of the image, stronger lines at the same distance are in other places. It can be a second
 * floor on the same sheet, with its own grid, or this grid is only the shadow of the real one.
 */
function hasOtherLines(
  views: readonly { readonly axes: readonly Axis[] }[],
  { grid, strength }: StrongGrid,
): boolean {
  return [grid.offsetX, grid.offsetY].some((offset, i) =>
    views.some(({ axes }) => {
      const axis = axes[i];
      if (!axis) return false;
      const end = axis.length / PARTS;
      return Array.from({ length: PARTS }, (_, part) => part * end).some((start) => {
        for (let away = NEAR; away <= grid.size - NEAR; away++) {
          const first = start + modulo(offset - 0.5 + away - start, grid.size);
          let sum = 0;
          let count = 0;
          for (let at = first; at < start + end; at += grid.size) {
            sum += Math.max(valueAt(axis.strength, at), 0);
            count++;
          }
          if (count >= MIN_LINES - 2 && sum / count > strength * OTHER_STRENGTH) return true;
        }
        return false;
      });
    }),
  );
}

/** The mean of each column in each horizontal band, then of each row in each vertical band. */
function project({ width, height, data }: GrayImage, reach: number): Float32Array[][] {
  return [
    projectOnAxis(data, { length: width, across: height, step: 1, stepAcross: width }, reach),
    projectOnAxis(data, { length: height, across: width, step: width, stepAcross: 1 }, reach),
  ];
}

function projectOnAxis(
  data: GrayImage["data"],
  { length, across, step, stepAcross }: Record<"length" | "across" | "step" | "stepAcross", number>,
  reach: number,
): Float32Array[] {
  const stride = Math.max(1, Math.floor(across / MAX_SAMPLES));
  return Array.from({ length: BANDS }, (_, band) => {
    const profile = new Float32Array(length);
    const first = Math.ceil((across * band) / BANDS);
    const end = Math.ceil((across * (band + 1)) / BANDS);
    const count = Math.ceil((end - first) / stride);
    const add = (at: number, sample: number) => {
      const pixel = at * step + (first + sample * stride) * stepAcross;
      const value = ridge(
        data[pixel] as number,
        data[pixel - reach * step] as number,
        data[pixel + reach * step] as number,
      );
      if (value !== 0) profile[at] = (profile[at] as number) + value / count;
    };
    // By rows in both directions, as the pixels are in the memory.
    if (step === 1) {
      for (let sample = 0; sample < count; sample++) {
        for (let at = reach; at < length - reach; at++) add(at, sample);
      }
    } else {
      for (let at = reach; at < length - reach; at++) {
        for (let sample = 0; sample < count; sample++) add(at, sample);
      }
    }
    return profile;
  });
}

/** How much a point is above both the others, or below both. */
function ridge(value: number, before: number, after: number): number {
  const a = value - before;
  const b = value - after;
  if (a > 0 && b > 0) return Math.min(a, b, CLIP);
  return a < 0 && b < 0 ? Math.max(a, b, -CLIP) : 0;
}

function toAxis(profiles: readonly Float32Array[], sign: number, reach: number): Axis {
  const length = profiles[0]?.length ?? 0;
  const all = new Float32Array(length);
  const strength = new Float32Array(length);
  const bands = profiles.map((profile) => {
    const middle = medianOf(profile);
    const spread = medianOf(profile.map((value) => Math.abs(value - middle)));
    const deviation = spread * 1.4826 + MIN_DEVIATION;
    const band = profile.map((value) => ((value - middle) * sign) / deviation);
    for (let i = 0; i < length; i++) {
      const value = Math.min(Math.max(band[i] as number, 0), MAX_DEVIATIONS);
      all[i] = (all[i] as number) + value / BANDS;
      strength[i] = (strength[i] as number) + ((profile[i] as number) * sign) / BANDS;
    }
    return band;
  });
  return { length, reach, bands, all, strength };
}

function findLines(axes: readonly Axis[]): StrongGrid | null {
  const shortest = Math.min(...axes.map(({ length }) => length));
  const largest = Math.min(MAX_SIZE, Math.floor(shortest / MIN_LINES));
  // From the smallest: two squares in place of one have all their lines too.
  for (const distance of listDistances(axes, largest).sort((a, b) => a - b)) {
    const lines = refine(axes, fitComb(axes, distance));
    if (lines.size < MIN_SIZE) continue;
    const confidence = Math.min(...axes.map((axis, i) => coverageOf(axis, lines, i)));
    if (confidence < MIN_CONFIDENCE) continue;
    if (axes.some((axis, i) => isShifted(axis, lines, i))) continue;
    if (isUneven(axes, lines) || hasLinesBetween(axes, lines)) continue;
    // Pixel 0 goes from 0 to 1, so the middle of a line is half a pixel further.
    const [offsetX = 0, offsetY = 0] = lines.offsets.map((at) => modulo(at + 0.5, lines.size));
    const strengths = axes.map((axis, i) => strengthOf(axis, lines, i));
    const strength = Math.min(...strengths);
    if (Math.max(...strengths) > strength * MAX_STRENGTH_RATIO) continue;
    return { grid: { size: lines.size, offsetX, offsetY }, confidence, strength };
  }
  return null;
}

/** The distances in pixels at which the lines repeat best, from an autocorrelation. */
function listDistances(axes: readonly Axis[], largest: number): number[] {
  const scores = new Float32Array(largest + 2);
  for (const { all, length } of axes) {
    let whole = 0;
    for (const value of all) whole += value * value;
    if (whole === 0) return [];
    for (let distance = MIN_SIZE - 1; distance < scores.length; distance++) {
      let sum = 0;
      for (let i = distance; i < length; i++) {
        sum += (all[i] as number) * (all[i - distance] as number);
      }
      const score = ((sum / (length - distance)) * length) / whole;
      scores[distance] = (scores[distance] as number) + score;
    }
  }
  const peaks: { distance: number; score: number }[] = [];
  for (let distance = MIN_SIZE; distance <= largest; distance++) {
    const score = scores[distance] as number;
    const isPeak =
      score >= (scores[distance - 1] as number) && score > (scores[distance + 1] as number);
    if (isPeak) peaks.push({ distance, score });
  }
  return peaks
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CANDIDATES)
    .map(({ distance }) => distance);
}

/** The size near `distance`, in fractions of a pixel, and the offsets that meet the most lines. */
function fitComb(axes: readonly Axis[], distance: number): Lines {
  const longest = Math.max(...axes.map(({ length }) => length));
  // The last line moves by one pixel at each step.
  const step = distance / longest;
  const wide = axes.map(({ all }) =>
    all.map((value, i) => Math.max(value, all[i - 1] ?? 0, all[i + 1] ?? 0)),
  );
  let best: Lines & { score: number } = { size: distance, offsets: [0, 0], score: -1 };
  for (let size = distance - 1; size <= distance + 1; size += step) {
    let score = 0;
    const offsets = wide.map((values) => {
      let highest = -1;
      let place = 0;
      for (let offset = 0; offset < size; offset++) {
        let sum = 0;
        let count = 0;
        for (let at = offset; at < values.length - 0.5; at += size) {
          sum += values[Math.round(at)] as number;
          count++;
        }
        if (sum / count <= highest) continue;
        highest = sum / count;
        place = offset;
      }
      score += highest;
      return place;
    });
    if (score > best.score) best = { size, offsets, score };
  }
  return best;
}

/** Moves the grid to the middle of the lines that are seen, with the same size in both directions. */
function refine(axes: readonly Axis[], start: Lines): Lines {
  let { size, offsets } = start;
  for (let round = 0; round < 3; round++) {
    let covariance = 0;
    let variance = 0;
    const means = axes.map((axis, i) => {
      const seen = placesOf(axis, { size, offsets }, i).flatMap(({ index, at }) => {
        const line = lineNear(axis, at);
        return line && Math.abs(line.at - at) <= Math.max(MAX_ERROR, axis.reach / 2)
          ? [{ index, ...line }]
          : [];
      });
      const total = seen.reduce((sum, { weight }) => sum + weight, 0) || 1;
      const index = seen.reduce((sum, line) => sum + line.index * line.weight, 0) / total;
      const at = seen.reduce((sum, line) => sum + line.at * line.weight, 0) / total;
      for (const line of seen) {
        covariance += line.weight * (line.index - index) * (line.at - at);
        variance += line.weight * (line.index - index) ** 2;
      }
      return { index, at, isEmpty: seen.length === 0 };
    });
    if (variance === 0) return { size, offsets };
    const next = covariance / variance;
    offsets = means.map(({ index, at, isEmpty }, i) =>
      isEmpty ? (offsets[i] ?? 0) : modulo(at - index * next, next),
    );
    size = next;
  }
  return { size, offsets };
}

/** Where the lines should be, in the pixels that can show one. */
function placesOf(axis: Axis, { size, offsets }: Lines, i: number) {
  const places: { index: number; at: number }[] = [];
  const offset = offsets[i] ?? 0;
  const edge = Math.max(2 * SLACK, axis.reach);
  for (let index = 0; offset + index * size < axis.length - 1 - edge; index++) {
    const at = offset + index * size;
    if (at >= edge) places.push({ index, at });
  }
  return places;
}

/** The middle of the strongest line near a place. */
function lineNear({ all, reach }: Axis, place: number): { at: number; weight: number } | null {
  const near = Math.round(place);
  const slack = Math.max(SLACK, reach / 2);
  let peak = near - slack;
  for (let i = peak; i <= near + slack; i++) {
    if ((all[i] ?? 0) > (all[peak] ?? 0)) peak = i;
  }
  const height = all[peak] ?? 0;
  if (height <= 0) return null;
  let weight = 0;
  let sum = 0;
  for (let i = peak - reach; i <= peak + reach; i++) {
    const value = all[i] ?? 0;
    // The rest is not of the line.
    if (value < height / 2) continue;
    weight += value;
    sum += value * i;
  }
  return { at: sum / weight, weight };
}

/** A part of the image has its lines in other places, as two floors drawn on one sheet. */
function isShifted(axis: Axis, lines: Lines, i: number): boolean {
  const shifts = placesOf(axis, lines, i).flatMap(({ at }) => {
    const line = lineNear(axis, at);
    return line ? [line.at - at] : [];
  });
  const third = Math.ceil(shifts.length / 3);
  return [0, 1, 2].some((part) => {
    const own = shifts.slice(part * third, (part + 1) * third);
    const sum = own.reduce((total, shift) => total + shift, 0);
    return Math.abs(sum) > MAX_SHIFT * own.length;
  });
}

/** The part of the lines that is seen, counting each one once for each band. */
function coverageOf(axis: Axis, lines: Lines, i: number): number {
  const places = placesOf(axis, lines, i);
  if (places.length < MIN_LINES - 1) return 0;
  return places.reduce((sum, { at }) => sum + seenAt(axis, at), 0) / places.length;
}

function strengthOf(axis: Axis, lines: Lines, i: number): number {
  const places = placesOf(axis, lines, i);
  return places.reduce((sum, { at }) => sum + valueAt(axis.strength, at), 0) / places.length;
}

const seenAt = ({ bands }: Axis, at: number): number =>
  bands.filter((band) => valueAt(band, at) >= SEEN).length / bands.length;

/** Some lines, always as many squares from each other, are those of a larger grid. */
function isUneven(axes: readonly Axis[], lines: Lines): boolean {
  for (let parts = 2; parts <= MAX_PARTS; parts++) {
    const isLarger = axes.map((axis, i) => {
      const groups = Array.from({ length: parts }, () => ({ strength: 0, seen: 0, count: 0 }));
      for (const { index, at } of placesOf(axis, lines, i)) {
        const group = groups[index % parts];
        if (!group) continue;
        group.strength += Math.max(valueAt(axis.strength, at), 0);
        group.seen += seenAt(axis, at);
        group.count++;
      }
      const stands = (key: "strength" | "seen") => {
        const means = groups.map((group) => group[key] / (group.count || 1));
        const highest = Math.max(...means);
        const others = (means.reduce((sum, mean) => sum + mean, 0) - highest) / (parts - 1);
        return { highest, others };
      };
      const [strength, seen] = [stands("strength"), stands("seen")];
      return (
        strength.highest > strength.others * MAX_STRENGTH_RATIO ||
        seen.highest > seen.others + MAX_COVERAGE_DIFFERENCE
      );
    });
    if (isLarger.every(Boolean)) return true;
  }
  return false;
}

/** The squares are divided by other lines, seen in many places. */
function hasLinesBetween(axes: readonly Axis[], { size, offsets }: Lines): boolean {
  for (let parts = 2; size / parts >= MIN_SIZE / 2; parts++) {
    const between = offsets.map((offset) => modulo(offset + size / parts, size));
    const seen = axes.map((axis, i) => coverageOf(axis, { size, offsets: between }, i));
    if (Math.min(...seen) > MAX_COVERAGE_BETWEEN) return true;
  }
  return false;
}

/** The highest in the pixel of a place and in the two beside it. */
function valueAt(values: Float32Array, place: number): number {
  const i = Math.round(place);
  return Math.max(values[i - 1] ?? 0, values[i] ?? 0, values[i + 1] ?? 0);
}

function medianOf(values: Float32Array): number {
  return values.toSorted()[Math.floor(values.length / 2)] ?? 0;
}

const modulo = (value: number, by: number): number => ((value % by) + by) % by;
