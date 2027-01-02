import { createCanvas } from "./map-images.ts";

const SIDE = 256;

export interface Portrait {
  background: string;
  skin: string;
  /** Of the clothes and of what is on the head. */
  color: string;
  head: "hood" | "hat" | "hair" | "ears" | "horns";
}

/** A simple face and shoulders, for a token. */
export function drawPortrait({ background, skin, color, head }: Portrait): Promise<Blob> {
  const { canvas, context } = createCanvas({ width: SIDE, height: SIDE });
  const fill = (style: string, trace: () => void) => {
    context.fillStyle = style;
    context.beginPath();
    trace();
    context.fill();
  };
  const ellipse = (x: number, y: number, width: number, height: number) =>
    context.ellipse(x, y, width, height, 0, 0, 2 * Math.PI);
  const polygon = (...points: [x: number, y: number][]) => {
    for (const [x, y] of points) context.lineTo(x, y);
  };

  const glow = context.createRadialGradient(128, 90, 20, 128, 128, 180);
  glow.addColorStop(0, background);
  glow.addColorStop(1, "#1b1613");
  context.fillStyle = glow;
  context.fillRect(0, 0, SIDE, SIDE);

  fill(color, () => ellipse(128, 262, 96, 82));
  if (head === "hood") fill(color, () => ellipse(128, 112, 70, 84));
  if (head === "hair") fill(color, () => ellipse(128, 118, 64, 74));
  if (head === "ears") {
    fill(color, () => polygon([70, 110], [76, 26], [124, 78]));
    fill(color, () => polygon([186, 110], [180, 26], [132, 78]));
  }
  if (head === "horns") {
    fill("#d9cdb0", () => polygon([80, 100], [44, 34], [112, 70]));
    fill("#d9cdb0", () => polygon([176, 100], [212, 34], [144, 70]));
  }
  fill(skin, () => ellipse(128, 124, 50, 60));
  if (head === "hat") {
    fill(color, () => polygon([78, 90], [140, 6], [178, 90]));
    fill(color, () => ellipse(128, 92, 82, 15));
  }
  if (head === "hair") fill(color, () => ellipse(128, 78, 52, 24));
  for (const x of [108, 148]) fill("#14100d", () => ellipse(x, 126, 6, 8));
  context.strokeStyle = "#14100d";
  context.lineWidth = 5;
  context.lineCap = "round";
  context.beginPath();
  context.arc(128, 142, 18, 0.25 * Math.PI, 0.75 * Math.PI);
  context.stroke();
  return canvas.convertToBlob();
}
