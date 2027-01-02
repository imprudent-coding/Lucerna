import {
  daylightSources,
  EPSILON,
  lightFrom,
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

type Source = LitArea["light"];

interface Lit {
  readonly source: Source;
  readonly drawing: MapLight["lights"][number];
}

interface Result {
  readonly scene: LitScene;
  readonly obstacles: Obstacles;
  /** By `keyOf`. */
  readonly lights: ReadonlyMap<string, Lit>;
  readonly drawing: MapLight;
}

/**
 * The light of a scene as the map view draws it. It keeps the last result, and computes again only
 * the sources that changed or that a changed wall or opening can reach. It compares values, because
 * a change from the server replaces the whole scene, but the same objects are faster.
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
    const lights = last ? keepLights(last, scene, obstacles) : new Map<string, Lit>();
    const sources: Source[] = [...scene.lights, ...daylightSources(obstacles, scene)];
    const wanted = new Map(sources.map((source) => [keyOf(source), source]));
    for (const key of lights.keys()) if (!wanted.has(key)) lights.delete(key);
    for (const [key, source] of wanted) {
      if (lights.has(key)) continue;
      lights.set(key, {
        source,
        drawing: toDrawing(lightFrom(obstacles, source, scene.grid.size)),
      });
    }
    const drawing = reuse(last?.drawing, {
      outdoors: OUTDOORS[scene.ambientLight],
      indoor: scene.zones.map(({ polygon }) => polygon),
      lights: [...wanted.keys()].flatMap((key) => lights.get(key)?.drawing ?? []),
    });
    this.#last = { scene, obstacles, lights, drawing };
    return drawing;
  }
}

/** Two sources with the same key give the same light. */
const keyOf = (source: Source) => {
  const { position, bright, dim, color } = source;
  return [position, bright, dim, color, "inwards" in source ? source.inwards : ""].join();
};

/** The objects of before in the place of equal ones, which the map view then does not draw again. */
function reuse(last: MapLight | undefined, next: MapLight): MapLight {
  if (!last) return next;
  const old = new Map(last.indoor.map((polygon) => [polygon.join(), polygon]));
  const indoor = next.indoor.map((polygon) => old.get(polygon.join()) ?? polygon);
  const isSame = <Item>(a: readonly Item[], b: readonly Item[]) =>
    a.length === b.length && a.every((item, i) => item === b[i]);
  return next.outdoors === last.outdoors &&
    isSame(indoor, last.indoor) &&
    isSame(next.lights, last.lights)
    ? last
    : { ...next, indoor };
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
function keepLights(last: Result, scene: LitScene, obstacles: Obstacles): Map<string, Lit> {
  if (scene.grid.size !== last.scene.grid.size || !isSameSize(scene, last.scene)) return new Map();
  if (obstacles === last.obstacles) return new Map(last.lights);
  const changes = difference(last.obstacles.segments, obstacles.segments);
  return new Map(
    [...last.lights].filter(([, { source }]) => {
      const [x, y] = source.position;
      const radius = (source.bright + source.dim) * scene.grid.size + 2 * EPSILON;
      return changes.every((segment) => pointSegmentDistance(x, y, segment) > radius);
    }),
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
