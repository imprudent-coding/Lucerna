import {
  EPSILON,
  lightScene,
  pointSegmentDistance,
  prepareObstacles,
  type LitArea,
  type Obstacles,
  type Segment,
} from "@lucerna/engine";
import type { Scene } from "@lucerna/schema";
import type { Size } from "../rendering/camera.ts";
import type { MapLight } from "../rendering/map-view.ts";

/** What the light depends on. */
export type LitScene = Pick<
  Scene,
  "grid" | "walls" | "openings" | "lights" | "zones" | "ambientLight"
> & { readonly image: Size };

const OUTDOORS = { day: "bright", twilight: "dim", night: "darkness" } as const;

interface Lit {
  readonly area: LitArea;
  readonly drawing: MapLight["lights"][number];
}

interface Result {
  readonly scene: LitScene;
  readonly obstacles: Obstacles;
  /** By source. */
  readonly lights: ReadonlyMap<LitArea["light"], Lit>;
  readonly drawing: MapLight;
}

/**
 * The light of a scene as the map view draws it. It keeps the last result, and computes again only
 * the sources that changed or that a changed wall or opening can reach. So give the same objects for
 * what did not change.
 */
export class SceneLight {
  #last: Result | null = null;

  /** Null if all is in the bright light of the day, where no source makes a difference. */
  update(scene: LitScene): MapLight | null {
    if (scene.ambientLight === "day" && scene.zones.length === 0) return null;
    const last = this.#last;
    if (last && isSameLight(last.scene, scene)) return last.drawing;

    const obstacles =
      last && hasSameWalls(last.scene, scene) ? last.obstacles : prepareObstacles(scene);
    const kept = last ? keepLights(last, scene, obstacles) : new Map<LitArea["light"], Lit>();
    const changed = scene.lights.filter((light) => !kept.has(light));
    for (const area of lightScene(obstacles, { ...scene, lights: changed }).lights) {
      kept.set(area.light, { area, drawing: toDrawing(area) });
    }
    const lights = new Map(
      scene.lights.flatMap((light) => {
        const lit = kept.get(light);
        return lit ? [[light, lit]] : [];
      }),
    );
    const drawing: MapLight = {
      outdoors: OUTDOORS[scene.ambientLight],
      indoor: scene.zones.map(({ polygon }) => polygon),
      lights: [...lights.values()].map((lit) => lit.drawing),
    };
    this.#last = { scene, obstacles, lights, drawing };
    return drawing;
  }
}

const isSameSize = (a: LitScene, b: LitScene) =>
  a.image.width === b.image.width && a.image.height === b.image.height;

const hasSameWalls = (a: LitScene, b: LitScene) =>
  a.walls === b.walls && a.openings === b.openings && isSameSize(a, b);

const isSameLight = (a: LitScene, b: LitScene) =>
  hasSameWalls(a, b) &&
  a.lights === b.lights &&
  a.zones === b.zones &&
  a.ambientLight === b.ambientLight &&
  a.grid.size === b.grid.size;

/** Those of before that no change reaches. */
function keepLights(
  last: Result,
  scene: LitScene,
  obstacles: Obstacles,
): Map<LitArea["light"], Lit> {
  if (scene.grid.size !== last.scene.grid.size || !isSameSize(scene, last.scene)) return new Map();
  if (obstacles === last.obstacles) return new Map(last.lights);
  const changes = difference(last.obstacles.segments, obstacles.segments);
  return new Map(
    [...last.lights].filter(
      ([
        {
          position: [x, y],
          bright,
          dim,
        },
      ]) => {
        const radius = (bright + dim) * scene.grid.size + 2 * EPSILON;
        return changes.every((segment) => pointSegmentDistance(x, y, segment) > radius);
      },
    ),
  );
}

/** The segments that are only in one of the two lists. */
function difference(before: readonly Segment[], after: readonly Segment[]): Segment[] {
  const key = ({ ax, ay, bx, by }: Segment) => `${ax},${ay},${bx},${by}`;
  const without = (list: readonly Segment[], others: readonly Segment[]) => {
    const keys = new Set(others.map(key));
    return list.filter((segment) => !keys.has(key(segment)));
  };
  return [...without(before, after), ...without(after, before)];
}

function toDrawing({ light: { color, position }, bright, lit }: LitArea): Lit["drawing"] {
  return {
    color,
    bright: { center: position, polygon: bright },
    lit: { center: position, polygon: lit },
  };
}
