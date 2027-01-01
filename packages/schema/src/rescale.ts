import { ErrorList } from "./errors.ts";
import type { Point } from "./geometry.ts";
import type { Grid } from "./grid.ts";
import { readVttScene, type ReadResult } from "./parse-vtt-scene.ts";
import { imageSizeSchema, type ImageSize, type VttScene } from "./vtt-scene.ts";

/** Accepted relative difference between the two aspect ratios, due to rounding to whole pixels. */
export const ASPECT_RATIO_TOLERANCE = 0.01;

export type RescaleResult = ReadResult;

/**
 * Moves what is measured in pixels from one image to a copy of another size. Each axis has its own
 * factor, so that the edges of the two images match exactly; the grid stays square and uses their
 * mean.
 */
export function scaleBetween(from: ImageSize, to: ImageSize) {
  // Multiplying first keeps a point on the edge exactly on the edge.
  const scaleX = (x: number) => (x * to.width) / from.width;
  const scaleY = (y: number) => (y * to.height) / from.height;
  return {
    point: ([x, y]: Point): Point => [scaleX(x), scaleY(y)],
    grid: ({ size, offsetX, offsetY }: Grid): Grid => ({
      size: (scaleX(size) + scaleY(size)) / 2,
      offsetX: scaleX(offsetX),
      offsetY: scaleY(offsetY),
    }),
  };
}

/**
 * Moves a scene from the analyzed image to the real one. Radii are in squares and do not change. The
 * result is validated, because in a much smaller image a grid or a
 * zone can become too small.
 */
export function rescaleScene(scene: VttScene, size: ImageSize): RescaleResult {
  const errors = new ErrorList();
  const image = imageSizeSchema.safeParse(size);
  if (!image.success) {
    errors.addIssues(image.error.issues, size, ["image"]);
    return errors.result();
  }

  const { width, height } = image.data;
  const expected = scene.image;
  const ratio = (width * expected.height) / (height * expected.width);
  if (Math.max(ratio, 1 / ratio) > 1 + ASPECT_RATIO_TOLERANCE) {
    errors.add("aspect_ratio_mismatch", ["image"], {
      expectedWidth: expected.width,
      expectedHeight: expected.height,
      width,
      height,
    });
    return errors.result();
  }

  const scale = scaleBetween(expected, image.data);

  return readVttScene({
    ...scene,
    image: image.data,
    grid: scale.grid(scene.grid),
    walls: scene.walls.map((wall) => ({ ...wall, points: wall.points.map(scale.point) })),
    openings: scene.openings.map((opening) => ({
      ...opening,
      from: scale.point(opening.from),
      to: scale.point(opening.to),
    })),
    lights: scene.lights.map((light) => ({ ...light, position: scale.point(light.position) })),
    zones: scene.zones.map((zone) => ({ ...zone, polygon: zone.polygon.map(scale.point) })),
  });
}
