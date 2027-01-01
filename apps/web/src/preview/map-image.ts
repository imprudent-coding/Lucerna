import {
  cutOpenings,
  lightScene,
  prepareObstacles,
  type Point,
  type Segment,
} from "@lucerna/engine";
import type { VttScene } from "@lucerna/schema";

const GRASS = [92, 24, 21] as const;
const FLOORS = [
  [32, 20, 42],
  [28, 13, 34],
] as const;
const WALL_EDGE = "#15110e";
const WALL = "#857766";
const DOOR = "#a8662f";
const WINDOW = "#9fd0e6";

/** Draws a generated map as a picture, so that it can be used as an uploaded one. */
export async function drawMapImage(scene: VttScene): Promise<Blob> {
  const { width, height } = scene.image;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser has no memory left for a picture.");
  context.lineCap = "round";
  context.lineJoin = "round";
  const square = scene.grid.size;

  fillSlabs(context, scene, square / 2, GRASS);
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
