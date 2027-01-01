import { distance, pointInPolygon, pointSegmentDistance, type Point } from "../geometry.ts";
import { DEFAULT_TORCH } from "../index.ts";
import { wallSegments } from "../openings.ts";
import { createBuilding, WING_HEIGHT, type Area, type Building } from "./building.ts";
import { createRandom, shuffle, type Random } from "./random.ts";
import { createRock, ROCK_MIN_SCALE } from "./rock.ts";
import type { GeneratedLight, GeneratedScene } from "./scene.ts";

export type * from "./scene.ts";

export interface MapOptions {
  /** An integer. The same options always give the same map. */
  seed: number;
  /** Width and height of the map, in squares. */
  columns?: number;
  rows?: number;
  /** Side of a square, in pixels. */
  gridSize?: number;
  /** Exact number of straight wall segments, before openings are cut. */
  wallSegments?: number;
  lights?: number;
}

export interface GeneratedMap {
  scene: GeneratedScene;
  /** Centers of five different squares where a character can stand, in pixels. */
  characters: Point[];
}

/** A place where lights and characters can be, in squares. */
interface Place extends Area {
  /** Outline in pixels, if the place is not the whole rectangle. */
  outline?: Point[];
}

const MIN_COLUMNS = 24;
const MIN_ROWS = WING_HEIGHT + 2;
const MIN_GRID_SIZE = 20;
const MIN_CAVE_SEGMENTS = 12;
const PILLAR_SEGMENTS = 8;
const MAX_PILLARS = 4;
const YARD_WIDTH = 3;
/** Free space around lights and characters, in squares. */
const CLEARANCE = 0.45;

const LIGHT_SOURCES = [
  { ...DEFAULT_TORCH, color: "#ffb066" },
  { bright: 1, dim: 1, color: "#ffd9a0" },
  { bright: 6, dim: 6, color: "#ffe8c0" },
] as const;

/**
 * A map to try the engine on: a building on the left, an open yard, and a cave on the right.
 * The building takes the wall segments it needs and the rock takes all the others.
 *
 * Throws a `RangeError` if an option is out of range or the map cannot hold what is asked.
 */
export function generateMap(options: MapOptions): GeneratedMap {
  const {
    seed,
    columns = 40,
    rows = 28,
    gridSize = 70,
    wallSegments: wallSegmentCount = 500,
    lights: lightCount = 10,
  } = options;
  requireInteger("seed", seed, Number.MIN_SAFE_INTEGER);
  requireInteger("columns", columns, MIN_COLUMNS);
  requireInteger("rows", rows, MIN_ROWS);
  requireInteger("gridSize", gridSize, MIN_GRID_SIZE);
  requireInteger("wallSegments", wallSegmentCount, 1);
  requireInteger("lights", lightCount, 0);

  const random = createRandom(seed);
  const toPixels = ([x, y]: Point): Point => [x * gridSize, y * gridSize];

  const buildingArea: Area = {
    left: 1,
    top: 1,
    right: 1 + random.integer(Math.floor(columns * 0.45), Math.floor(columns * 0.55)),
    bottom: rows - 1,
  };
  const building = createBuilding(buildingArea, random);
  const buildingSegments = building.walls.reduce((sum, points) => sum + points.length - 1, 0);

  const yard: Area = {
    ...buildingArea,
    left: buildingArea.right,
    right: buildingArea.right + YARD_WIDTH,
  };
  const caveArea: Area = { ...buildingArea, left: yard.right, right: columns - 1 };
  const caveSegments = wallSegmentCount - buildingSegments;
  if (caveSegments < MIN_CAVE_SEGMENTS) {
    throw new RangeError(
      `This map needs at least ${buildingSegments + MIN_CAVE_SEGMENTS} wall segments, not ${wallSegmentCount}`,
    );
  }
  const { outline, pillars } = createCave(caveArea, caveSegments, gridSize, random);

  const walls = [...building.walls.map((points) => points.map(toPixels)), outline, ...pillars];
  const segments = walls.flatMap((points) => wallSegments({ points }));
  const isFree = (point: Point, place: Place) =>
    (place.outline === undefined || pointInPolygon(point, place.outline)) &&
    !pillars.some((pillar) => pointInPolygon(point, pillar)) &&
    segments.every((s) => pointSegmentDistance(point[0], point[1], s) >= CLEARANCE * gridSize);

  const cave: Place = { ...caveArea, outline };
  const places: Place[] = [cave, yard, ...building.corridors, ...building.rooms];

  // Light in the cave comes first: it is where the many short segments matter most.
  const lightPlaces = [cave, ...shuffle(places, random)];
  const lightPositions = spread(lightPlaces, lightCount, (place, others) => {
    const point: Point = [
      Math.round((place.left + random.next() * (place.right - place.left)) * gridSize),
      Math.round((place.top + random.next() * (place.bottom - place.top)) * gridSize),
    ];
    const isApart = others.every((other) => distance(point, other) >= gridSize);
    return isApart && isFree(point, place) ? point : null;
  });
  const characters = spread(places, 5, (place, others) => {
    const point = toPixels([
      random.integer(place.left, place.right - 1) + 0.5,
      random.integer(place.top, place.bottom - 1) + 0.5,
    ]);
    const isApart = others.every((other) => distance(point, other) >= gridSize);
    return isApart && isFree(point, place) ? point : null;
  });

  const { left, top, right, bottom } = buildingArea;
  const corners: Point[] = [
    [left, top],
    [right, top],
    [right, bottom],
    [left, bottom],
  ];
  return {
    scene: {
      format: "vtt-scene",
      version: 1,
      image: { width: columns * gridSize, height: rows * gridSize },
      grid: { size: gridSize, offsetX: 0, offsetY: 0 },
      walls: walls.map((points, i) => ({ id: `w${i + 1}`, points, confidence: 1 })),
      openings: building.openings.map(({ kind, from, to }, i) => ({
        id: `o${i + 1}`,
        from: toPixels(from),
        to: toPixels(to),
        ...describeOpening(kind),
        confidence: 1,
      })),
      lights: lightPositions.map((position, i) => createLight(`l${i + 1}`, position, random)),
      zones: [
        { id: "z1", type: "indoor", polygon: corners.map(toPixels) },
        { id: "z2", type: "indoor", polygon: outline },
      ],
    },
    characters,
  };
}

function createCave(area: Area, segments: number, gridSize: number, random: Random) {
  const center: Point = [
    ((area.left + area.right) / 2) * gridSize,
    ((area.top + area.bottom) / 2) * gridSize,
  ];
  const halfWidth = ((area.right - area.left) / 2) * gridSize;
  const halfHeight = ((area.bottom - area.top) / 2) * gridSize;

  // One pillar in each quarter, in the part of the cave that the outline never reaches.
  const pillarCount = Math.min(MAX_PILLARS, Math.floor(segments / 40));
  const radius = Math.min(gridSize, 0.12 * Math.min(halfWidth, halfHeight));
  const reach = ROCK_MIN_SCALE - 0.24;
  const pillars = Array.from({ length: pillarCount }, (_, i) => {
    const offset = () => reach - 0.1 * random.next();
    const pillarCenter: Point = [
      center[0] + (i % 2 === 0 ? 1 : -1) * offset() * halfWidth,
      center[1] + (i < 2 ? 1 : -1) * offset() * halfHeight,
    ];
    return createRock(
      {
        center: pillarCenter,
        halfWidth: radius,
        halfHeight: radius,
        segments: PILLAR_SEGMENTS,
        mouth: 0,
      },
      random,
    );
  });
  const outline = createRock(
    {
      center,
      halfWidth,
      halfHeight,
      segments: segments - pillarCount * PILLAR_SEGMENTS,
      mouth: 2 * gridSize,
    },
    random,
  );
  return { outline, pillars };
}

/** Puts `count` points in the places, in turn, skipping a place where there is no room left. */
function spread(
  places: readonly Place[],
  count: number,
  attempt: (place: Place, others: readonly Point[]) => Point | null,
): Point[] {
  const points: Point[] = [];
  while (points.length < count) {
    const before = points.length;
    for (const place of places) {
      if (points.length === count) break;
      let point: Point | null = null;
      for (let i = 0; i < 100 && point === null; i++) point = attempt(place, points);
      if (point !== null) points.push(point);
    }
    if (points.length === before) {
      throw new RangeError(`This map has room for ${before} lights or characters, not ${count}`);
    }
  }
  return points;
}

function describeOpening(kind: Building["openings"][number]["kind"]) {
  switch (kind) {
    case "open_door":
      return { type: "door", state: "open" } as const;
    case "closed_door":
      return { type: "door", state: "closed" } as const;
    case "secret_door":
      return { type: "secret_door", state: "closed" } as const;
    case "window":
      return { type: "window" } as const;
  }
}

function createLight(id: string, position: Point, random: Random): GeneratedLight {
  const source = LIGHT_SOURCES[random.integer(0, LIGHT_SOURCES.length - 1)] ?? LIGHT_SOURCES[0];
  return { id, position, ...source, confidence: 1 };
}

function requireInteger(name: string, value: number, min: number): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be an integer of at least ${min}, not ${value}`);
  }
}
