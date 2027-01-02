import {
  cutOpenings,
  lightScene,
  prepareObstacles,
  type Point,
  type Segment,
} from "@lucerna/engine";
import type { ImageSize, VttScene } from "@lucerna/schema";

const GRASS = [92, 24, 21] as const;
const ROCK = [28, 10, 11] as const;
const FLOORS = [
  [32, 20, 42],
  [28, 13, 34],
] as const;
const WALL_EDGE = "#15110e";
const WALL = "#857766";
const DOOR = "#a8662f";
const WINDOW = "#9fd0e6";

/** A part of a generated map. */
export interface MapPart extends ImageSize {
  scene: VttScene;
  /** Where the part starts, in pixels of the whole map. */
  left: number;
  isUnderground: boolean;
}

/** Draws it as a picture, so that it can be used as an uploaded one. */
export function drawMapPart({ scene, left, isUnderground, ...size }: MapPart): Promise<Blob> {
  const { canvas, context } = createCanvas(size);
  context.translate(-left, 0);
  context.lineCap = "round";
  context.lineJoin = "round";
  const square = scene.grid.size;

  fillSlabs(context, scene, square / 2, isUnderground ? ROCK : GRASS);
  scene.zones.forEach(({ polygon }, i) => {
    context.save();
    tracePath(context, polygon);
    context.clip();
    fillSlabs(context, scene, square, FLOORS[i % FLOORS.length] ?? FLOORS[0]);
    context.restore();
  });
  const { lights } = lightScene(prepareObstacles(scene), { ...scene, ambientLight: "night" });
  for (const { light, lit } of lights) {
    context.save();
    tracePath(context, lit);
    context.clip();
    fillGlow(context, light.position, (light.bright + light.dim) * square, light.color);
    context.restore();
  }

  const { walls, openings } = cutOpenings(scene.walls, scene.openings);
  const segmentsOf = (type: string) =>
    openings.flatMap(({ segment }, i) => (scene.openings[i]?.type === type ? [segment] : []));
  // A secret door looks like a wall.
  const solid = [...walls, ...segmentsOf("secret_door")];
  strokeSegments(context, solid, WALL_EDGE, square * 0.26);
  strokeSegments(context, solid, WALL, square * 0.14);
  strokeSegments(context, segmentsOf("door"), DOOR, square * 0.16);
  strokeSegments(context, segmentsOf("window"), WINDOW, square * 0.1);
  return canvas.convertToBlob();
}

/** A clearing in a wood, with a path to a ruin. Nothing in the drawing shows a grid. */
export function drawClearing(size: ImageSize, square: number): Promise<Blob> {
  const { canvas, context } = createCanvas(size);
  const { width, height } = size;
  const random = createNoise();
  const blot = (x: number, y: number, radius: number, color: string) => {
    context.fillStyle = color;
    context.beginPath();
    context.ellipse(x, y, radius, radius * (0.7 + random() * 0.3), random() * 3, 0, 2 * Math.PI);
    context.fill();
  };
  context.fillStyle = "#4c5f34";
  context.fillRect(0, 0, width, height);
  for (let i = 0; i < 900; i++) {
    const color = `hsl(${75 + random() * 30} 30% ${24 + random() * 12}% / 35%)`;
    blot(random() * width, random() * height, square * (0.2 + random()), color);
  }

  context.lineCap = "round";
  for (const [color, thickness] of [
    ["#6b5a3c", 1.5],
    ["#8a7650", 1.2],
  ] as const) {
    context.strokeStyle = color;
    context.lineWidth = square * thickness;
    context.beginPath();
    context.moveTo(-square, height * 0.8);
    context.bezierCurveTo(width * 0.3, height * 0.9, width * 0.3, height * 0.3, width * 0.6, height * 0.45); // prettier-ignore
    context.stroke();
  }

  // Of four squares by three.
  const [ruinX, ruinY] = [width * 0.6, height * 0.45 - 1.5 * square];
  context.fillStyle = "#77705f";
  context.fillRect(ruinX, ruinY, 4 * square, 3 * square);
  context.setLineDash([square * 0.7, square * 0.3]);
  context.strokeStyle = "#b3a992";
  context.lineWidth = square * 0.25;
  context.strokeRect(ruinX, ruinY, 4 * square, 3 * square);

  for (let i = 0; i < 420; i++) {
    const [x, y] = [random() * width, random() * height];
    const fromCenter = Math.hypot((x / width - 0.5) * 2, (y / height - 0.5) * 2);
    if (fromCenter < 0.85 + random() * 0.15) continue;
    const radius = square * (0.6 + random() * 0.7);
    blot(x + radius * 0.15, y + radius * 0.2, radius, "rgb(10 15 5 / 45%)");
    blot(x, y, radius, `hsl(${95 + random() * 30} 32% ${16 + random() * 8}%)`);
    blot(x - radius * 0.2, y - radius * 0.2, radius * 0.5, "rgb(150 180 90 / 15%)");
  }
  return canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
}

/** Always the same numbers, from 0 to 1. */
function createNoise(): () => number {
  let state = 1;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

export function createCanvas({ width, height }: ImageSize) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser has no memory left for a picture.");
  return { canvas, context };
}

type Context = OffscreenCanvasRenderingContext2D;

/** Squares of slightly different shades, always the same ones. */
function fillSlabs(
  context: Context,
  { image }: VttScene,
  side: number,
  [hue, saturation, lightness]: readonly [number, number, number],
): void {
  for (let row = 0; row * side < image.height; row++) {
    for (let column = 0; column * side < image.width; column++) {
      const noise = Math.abs(Math.sin(column * 12.9898 + row * 78.233) * 43758.5453) % 1;
      context.fillStyle = `hsl(${hue} ${saturation}% ${lightness + (noise - 0.5) * 5}%)`;
      context.fillRect(column * side, row * side, side, side);
    }
  }
}

function fillGlow(context: Context, [x, y]: Point, radius: number, color: string): void {
  const glow = context.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, `${color}88`);
  glow.addColorStop(1, `${color}00`);
  context.fillStyle = glow;
  context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
}

function tracePath(context: Context, points: readonly Point[]): void {
  context.beginPath();
  for (const [x, y] of points) context.lineTo(x, y);
  context.closePath();
}

function strokeSegments(
  context: Context,
  segments: readonly Segment[],
  color: string,
  width: number,
): void {
  context.strokeStyle = color;
  context.lineWidth = width;
  context.beginPath();
  for (const { ax, ay, bx, by } of segments) {
    context.moveTo(ax, ay);
    context.lineTo(bx, by);
  }
  context.stroke();
}
