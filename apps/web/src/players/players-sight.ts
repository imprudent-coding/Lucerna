import { lookFrom, maxLooks, prepareObstacles, type Obstacles } from "@lucerna/engine";
import { decodeMask, type PlayersView } from "@lucerna/schema";
import { SceneLight } from "../map/scene-light.ts";
import type { FogCells, FogView, MapFog, MapLight } from "../rendering/map-view.ts";

type TableView = Extract<PlayersView, { stage: "table" }>;
export type SceneView = NonNullable<TableView["scene"]>;
type Exploration = NonNullable<SceneView["exploration"]>;

interface Look {
  readonly key: string;
  readonly obstacles: Obstacles;
  readonly view: FogView;
}

interface Result {
  readonly scene: SceneView;
  readonly obstacles: Obstacles;
  readonly light: MapLight | null;
  /** By the creature that looks. */
  readonly looks: ReadonlyMap<string, Look>;
  /** All that decides what is seen, but for where the characters stand and what they explored. */
  readonly basisKey: string;
  readonly fog: MapFog;
}

/**
 * What the players see of the scene in their view, as the map view draws it. Each view from the server is whole:
 * this recognizes by value what did not change, and computes again only the rest.
 */
export class PlayersSight {
  readonly #light = new SceneLight();
  #last: Result | null = null;

  update(view: TableView, received: SceneView): { light: MapLight | null; fog: MapFog | null } {
    const last = this.#last;
    const scene = keepSame(last?.scene, received);
    const light = this.#light.update(scene);
    if (view.visionMode === "everything") {
      this.#last = null;
      return { light, fog: null };
    }
    const hasSameWalls = last && last.scene.walls === scene.walls && last.scene.openings === scene.openings && last.scene.image === scene.image; // prettier-ignore
    const obstacles = hasSameWalls ? last.obstacles : prepareObstacles(scene);

    const looks = new Map<string, Look>();
    const watchers: unknown[] = [];
    for (const creature of view.creatures) {
      if (creature.kind !== "character" || !creature.sight) continue;
      const { id } = creature;
      const token = scene.tokens.find(({ creatureId }) => creatureId === id);
      if (!token) continue;
      if (looks.size >= maxLooks(obstacles)) break;
      const { position } = token;
      const { darkvision } = creature.sight;
      const isDimmed = view.highlightedId !== undefined && view.highlightedId !== id;
      watchers.push([id, darkvision, isDimmed]);
      const key = JSON.stringify([position, darkvision, isDimmed, scene.grid.size]);
      const old = last?.looks.get(id);
      if (old?.key === key && old.obstacles === obstacles) {
        looks.set(id, old);
        continue;
      }
      const seen = lookFrom(obstacles, { id, position, darkvision, contributes: true }, scene.grid.size); // prettier-ignore
      const areaOf = (polygon: typeof seen.sight) => ({ center: position, polygon });
      const sight = { sight: areaOf(seen.sight), darkvision: areaOf(seen.darkvision), isDimmed };
      looks.set(id, { key, obstacles, view: sight });
    }

    const { exploration } = scene;
    const cells =
      last && last.scene.exploration === exploration ? last.fog.cells : readCells(exploration);
    const basisKey = JSON.stringify([view.visionMode, watchers, scene.grid.size, exploration?.covered]); // prettier-ignore
    const isSameBasis =
      last?.obstacles === obstacles &&
      last.light === light &&
      last.basisKey === basisKey &&
      isStillExplored(last.fog.cells, cells);
    const views = [...looks.values()].map((look) => look.view);
    const isSame =
      isSameBasis &&
      last.fog.cells === cells &&
      last.fog.views.length === views.length &&
      last.fog.views.every((other, i) => other === views[i]);
    const fog = isSame ? last.fog : { views, cells, basis: isSameBasis ? last.fog.basis : {} };
    this.#last = { scene, obstacles, light, looks, basisKey, fog };
    return { light, fog };
  }
}

/** The parts of the last scene in the place of equal ones. */
function keepSame(last: SceneView | undefined, next: SceneView): SceneView {
  if (!last) return next;
  const keep = <Key extends keyof SceneView>(key: Key): SceneView[Key] =>
    JSON.stringify(last[key]) === JSON.stringify(next[key]) ? last[key] : next[key];
  return {
    ...next,
    image: keep("image"),
    grid: keep("grid"),
    walls: keep("walls"),
    openings: keep("openings"),
    lights: keep("lights"),
    zones: keep("zones"),
    exploration: keep("exploration"),
  };
}

function readCells(exploration: Exploration | undefined): FogCells | null {
  if (!exploration) return null;
  const { cellSize, columns, rows, explored, covered } = exploration;
  return {
    cellSize,
    columns,
    rows,
    explored: decodeMask(explored),
    covered: covered === undefined ? undefined : decodeMask(covered),
  };
}

/** Walking only adds places. What the GM took away must go at once. */
function isStillExplored(before: FogCells | null, now: FogCells | null): boolean {
  if (before === now || !before) return before === now;
  return (
    now?.cellSize === before.cellSize &&
    now.columns === before.columns &&
    now.rows === before.rows &&
    before.explored.every((byte, i) => (byte & ~(now.explored[i] ?? 0)) === 0)
  );
}
