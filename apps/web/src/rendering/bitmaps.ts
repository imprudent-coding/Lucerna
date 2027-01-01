import type { ImageSource } from "./map-view.ts";
import { FinalError } from "./retries.ts";

/** Side of the picture of a token, in pixels. A token rarely covers more of the screen. */
const DISC_SIDE = 512;
const INITIALS_SIDE = 256;
const DISC_COLOR = "#3b3028";
const INITIALS_COLOR = "#f4ead8";

export async function loadBitmap(source: ImageSource, signal: AbortSignal): Promise<ImageBitmap> {
  let file = source;
  if (typeof file === "string") {
    const response = await fetch(file, { signal });
    if (!response.ok) {
      const { status } = response;
      const isFinal = status < 500 && status !== 408 && status !== 429;
      throw new (isFinal ? FinalError : Error)(`The image cannot be loaded: HTTP ${status}`);
    }
    file = await response.blob();
  }
  const bitmap = await createImageBitmap(file).catch((cause: unknown) => {
    throw new FinalError("The image cannot be read", { cause });
  });
  if (signal.aborted) bitmap.close();
  signal.throwIfAborted();
  return bitmap;
}

/** The middle of an image, in a circle. Closes the image. */
export function cutDisc(image: ImageBitmap): ImageBitmap {
  const crop = Math.min(image.width, image.height);
  const side = Math.min(crop, DISC_SIDE);
  const disc = drawDisc(side, (context) => {
    const x = (image.width - crop) / 2;
    const y = (image.height - crop) / 2;
    context.imageSmoothingQuality = "high";
    context.drawImage(image, x, y, crop, crop, 0, 0, side, side);
  });
  image.close();
  return disc;
}

export function drawInitials(initials: string): ImageBitmap {
  return drawDisc(INITIALS_SIDE, (context) => {
    context.font = `600 ${INITIALS_SIDE * 0.42}px system-ui, sans-serif`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = INITIALS_COLOR;
    context.fillText(initials, INITIALS_SIDE / 2, INITIALS_SIDE * 0.53, INITIALS_SIDE * 0.8);
  });
}

function drawDisc(
  side: number,
  draw: (context: OffscreenCanvasRenderingContext2D) => void,
): ImageBitmap {
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The browser has no memory left for a picture.");
  context.beginPath();
  context.arc(side / 2, side / 2, side / 2, 0, 2 * Math.PI);
  context.fillStyle = DISC_COLOR;
  context.fill();
  context.clip();
  draw(context);
  return canvas.transferToImageBitmap();
}
