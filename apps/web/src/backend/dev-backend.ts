import { cutOpenings } from "@lucerna/engine";
import type { VttScene } from "@lucerna/schema";
import type { Backend } from "./backend.ts";
import { createMemoryBackend } from "./memory-backend.ts";
import { createSampleData } from "./sample.ts";

/** Only for `pnpm dev`, at the addresses `/?sample` and `/?empty`, which has no administrator yet. */
export async function createDevBackend(): Promise<Backend> {
  const data = await createSampleData(drawMap);
  if (new URLSearchParams(window.location.search).has("empty")) {
    data.users = [];
    data.tables = [];
    delete data.currentUserId;
  }
  return createMemoryBackend(data);
}

/** A plain drawing: rooms, walls and doors. */
function drawMap(scene: VttScene): Promise<Blob> {
  const canvas = new OffscreenCanvas(scene.image.width, scene.image.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser has no memory left for a picture.");
  context.fillStyle = "#2f3a2a";
  context.fillRect(0, 0, canvas.width, canvas.height);

  context.fillStyle = "#5b4a39";
  for (const { polygon } of scene.zones) {
    context.beginPath();
    for (const [x, y] of polygon) context.lineTo(x, y);
    context.fill();
  }

  const { walls, openings } = cutOpenings(scene.walls, scene.openings);
  context.lineCap = "round";
  context.lineWidth = scene.grid.size * 0.18;
  const isDoor = (index: number) => scene.openings[index]?.type === "door";
  const segments = openings.map(({ segment }) => segment);
  // The players see this picture too, so a secret door is drawn as a wall.
  const solid = [...walls, ...segments.filter((_, index) => !isDoor(index))];
  const doors = segments.filter((_, index) => isDoor(index));
  for (const [lines, color] of [
    [solid, "#a99a86"],
    [doors, "#b8702f"],
  ] as const) {
    // prettier-ignore
    context.strokeStyle = color;
    context.beginPath();
    for (const { ax, ay, bx, by } of lines) {
      context.moveTo(ax, ay);
      context.lineTo(bx, by);
    }
    context.stroke();
  }
  return canvas.convertToBlob();
}
