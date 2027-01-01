import { ErrorList, type SceneError } from "./errors.ts";
import type { Point } from "./geometry.ts";
import { gridSchema } from "./grid.ts";
import { imageSizeSchema, type ImageSize, type VttScene } from "./vtt-scene.ts";

/** Accepted relative difference between the two aspect ratios, due to rounding to whole pixels. */
export const ASPECT_RATIO_TOLERANCE = 0.01;

export type RescaleResult =
  { ok: true; scene: VttScene } | { ok: false; errors: SceneError[]; truncated: boolean };

/**
 * Moves a scene from the analyzed image to the real one. Radii are in squares and do not change.
 * Each axis has its own factor, so that the edges of the two images match exactly; the grid stays
 * square and uses their mean.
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

  // Multiplying first keeps a point on the edge exactly on the edge.
  const scaleX = (x: number) => (x * width) / expected.width;
  const scaleY = (y: number) => (y * height) / expected.height;
  const scalePoint = ([x, y]: Point): Point => [scaleX(x), scaleY(y)];

  const scaledGrid = {
    ...scene.grid,
    size: (scaleX(scene.grid.size) + scaleY(scene.grid.size)) / 2,
    offsetX: scaleX(scene.grid.offsetX),
    offsetY: scaleY(scene.grid.offsetY),
  };
  const grid = gridSchema.safeParse(scaledGrid);
  if (!grid.success) {
    errors.addIssues(grid.error.issues, scaledGrid, ["grid"]);
    return errors.result();
  }

  return {
    ok: true,
    scene: {
      ...scene,
      image: image.data,
      grid: grid.data,
      walls: scene.walls.map((wall) => ({ ...wall, points: wall.points.map(scalePoint) })),
      openings: scene.openings.map((opening) => ({
        ...opening,
        from: scalePoint(opening.from),
        to: scalePoint(opening.to),
      })),
      lights: scene.lights.map((light) => ({ ...light, position: scalePoint(light.position) })),
      zones: scene.zones.map((zone) => ({ ...zone, polygon: zone.polygon.map(scalePoint) })),
    },
  };
}
