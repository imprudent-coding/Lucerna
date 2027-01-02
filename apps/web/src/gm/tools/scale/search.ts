import type { FoundGrid } from "@lucerna/engine";
import type { ImageSource } from "../../../rendering/map-view.ts";

/**
 * Looks for a grid in the drawing without stopping the page, which takes some seconds on a large map.
 * Null if there is none, or if the image cannot be read.
 */
export function searchGrid(source: ImageSource, signal: AbortSignal): Promise<FoundGrid | null> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./find-grid.worker.ts", import.meta.url), {
      type: "module",
    });
    const end = (found: FoundGrid | null) => {
      worker.terminate();
      resolve(found);
    };
    worker.onmessage = ({ data }: MessageEvent<FoundGrid | null>) => end(data);
    worker.onerror = () => end(null);
    signal.addEventListener("abort", () => end(null));
    worker.postMessage(source);
  });
}
