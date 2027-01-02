import { findGrid, type GrayImage } from "@lucerna/engine";
import type { ImageSource } from "../../../rendering/map-view.ts";

/** Rows read at once, as the colors take four times the memory of the brightness. */
const ROWS = 512;

async function readBrightness(source: ImageSource): Promise<GrayImage> {
  let blob = source;
  if (typeof blob === "string") {
    const response = await fetch(blob);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    blob = await response.blob();
  }
  const bitmap = await createImageBitmap(blob);
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, Math.min(ROWS, height));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("There is no memory left for the image");
  const data = new Uint8Array(width * height);
  for (let top = 0; top < height; top += ROWS) {
    const rows = Math.min(ROWS, height - top);
    context.clearRect(0, 0, width, rows);
    context.drawImage(bitmap, 0, -top);
    const colors = context.getImageData(0, 0, width, rows).data;
    for (let i = 0, from = 0; from < colors.length; i++, from += 4) {
      const [red, green, blue] = [colors[from], colors[from + 1], colors[from + 2]] as [number, number, number]; // prettier-ignore
      data[top * width + i] = (red * 77 + green * 151 + blue * 28) >> 8;
    }
  }
  bitmap.close();
  return { width, height, data };
}

addEventListener("message", ({ data }: MessageEvent<ImageSource>) => {
  readBrightness(data).then(
    (image) => postMessage(findGrid(image)),
    (error: unknown) => {
      console.error(error);
      postMessage(null);
    },
  );
});
