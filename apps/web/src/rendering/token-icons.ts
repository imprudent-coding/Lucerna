import { inkOn, PRIVATE_DASH, textPlace, type IconDrawing } from "../markers/icons.ts";

/** In pixels. An icon rarely covers more of the screen. */
const TEXTURE_SIDE = 96;
/** The icons are on a square of 24. The border keeps them apart from any map. */
const VIEW_SIDE = 25.6;
const INK = "#15120f";

/** Of an icon among those of a token, whose side is 100. */
const ICON_SIDE = 36;
/** With more than three. */
const CROWDED_SIDE = 31;
/** How far from the center of the token: half out of it, to leave the picture free. */
const DISTANCE = 39;

export interface IconPlace {
  readonly x: number;
  readonly y: number;
  readonly side: number;
}

/** Along the lower border of a token, from the left. On a large token they are not as large as it is. */
export function placeIcons(count: number, tokenSize: number): IconPlace[] {
  const scale = Math.min(1, 1.4 / tokenSize);
  const side = (count > 3 ? CROWDED_SIDE : ICON_SIDE) * scale;
  const step = 2 * Math.asin((side * 1.02) / (2 * DISTANCE));
  return Array.from({ length: count }, (_, index) => {
    const angle = Math.PI / 2 + ((count - 1) / 2 - index) * step;
    return { x: DISTANCE * Math.cos(angle), y: DISTANCE * Math.sin(angle), side };
  });
}

/** The same as `MarkerIcon`, for the graphics card. */
export function drawIcon(drawing: IconDrawing, isPrivate: boolean): ImageBitmap {
  const canvas = new OffscreenCanvas(TEXTURE_SIDE, TEXTURE_SIDE);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser has no memory left for a picture.");
  const { color, parts, text } = drawing;
  const disc = isPrivate ? INK : color;
  const ink = isPrivate ? color : inkOn(color);
  const scale = TEXTURE_SIDE / VIEW_SIDE;
  context.scale(scale, scale);
  context.translate((VIEW_SIDE - 24) / 2, (VIEW_SIDE - 24) / 2);
  const fillCircle = (radius: number, style: string) => {
    context.beginPath();
    context.arc(12, 12, radius, 0, 2 * Math.PI);
    context.fillStyle = style;
    context.fill();
  };
  fillCircle(12.6, INK);
  fillCircle(11, disc);
  if (isPrivate) {
    context.beginPath();
    context.arc(12, 12, 11, 0, 2 * Math.PI);
    context.setLineDash([...PRIVATE_DASH]);
    context.lineWidth = 1.6;
    context.strokeStyle = color;
    context.stroke();
  }
  for (const { d, width, dash, isCut } of parts) {
    const path = new Path2D(d);
    const style = isCut ? disc : ink;
    if (width === undefined) {
      context.fillStyle = style;
      context.fill(path);
      continue;
    }
    context.setLineDash([...(dash ?? [])]);
    context.lineCap = dash ? "butt" : "round";
    context.lineJoin = "round";
    context.lineWidth = width;
    context.strokeStyle = style;
    context.stroke(path);
  }
  if (text !== undefined) {
    const { x, size } = textPlace(drawing);
    context.font = `800 ${size}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "alphabetic";
    context.fillStyle = ink;
    context.fillText(text, x, 12 + size * 0.36);
  }
  return canvas.transferToImageBitmap();
}
