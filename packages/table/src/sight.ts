import {
  distance,
  lightScene,
  lookFrom,
  maxLooks,
  prepareObstacles,
  viewPoint,
  type CreatureView,
  type Lighting,
  type Obstacles,
} from "@lucerna/engine";
import {
  contributesToPartyView,
  toPlayersWalls,
  type Creature,
  type GameState,
  type PlayersWalls,
  type Point,
  type Scene,
  type Token,
} from "@lucerna/schema";
import { emptyMask, fillPolygon, hasCellAt, readMask, removeMask, sameCells, type Cells } from "./cells.ts"; // prettier-ignore
import { shownSize } from "./tokens.ts";

/** Places looked at on each side of a token: this many for each square, within these limits. */
const SAMPLES = { perSquare: 5, min: 5, max: 40 } as const;
/** More than a corner, or than the edge of a token beyond a wall: about a fifth of a token of one square. */
const SEEN_SAMPLES = 4;

/**
 * What looking for the tokens can cost, in lights asked about one place: under a second. Past it the others
 * are not in sight. It is far above any real scene.
 */
const MAX_LOOKUPS = 10_000_000;
/** Corners of zones that take as long as one light. */
const CORNERS_PER_LIGHT = 8;

interface Place {
  readonly scene: Scene;
  readonly wallsKey: string;
  readonly obstacles: Obstacles;
  readonly lightKey: string;
  readonly lighting: Lighting;
}

interface Look {
  readonly obstacles: Obstacles;
  readonly key: string;
  readonly view: CreatureView;
}

/**
 * What the characters see of the scene shown, computed with the engine. It keeps the last results, and
 * uses one only for the same walls, light and place: the same state always gives the same answer, with a
 * new `Sight` too. One for each table is enough.
 */
export class Sight {
  #place: Place | undefined;
  #looks = new Map<string, Look>();
  #lit: { lighting: Lighting; cells: Cells; mask: Uint8Array } | undefined;
  #walls: PlayersWalls | undefined;

  /** The slow part of `toPlayersView`. */
  wallsOf(scene: Scene): PlayersWalls {
    return (this.#walls = toPlayersWalls(scene, this.#walls));
  }

  /** The tokens of the scene that these characters see now, without those in covered cells. */
  tokensInSight(state: GameState, watcherIds: readonly string[]): Set<string> {
    const { scene, exploration } = state;
    const ids = new Set<string>();
    if (!scene || watcherIds.length === 0) return ids;
    const { lighting } = this.#placeOf(scene);
    const views = this.#viewsOf(state, scene, watcherIds);
    if (views.length === 0) return ids;
    const covered = readMask(exploration?.covered);
    const daylight: Lighting = { ...lighting, ambientLight: "day", zones: [], lights: [] };
    const corners = lighting.zones.reduce((sum, { polygon }) => sum + polygon.length, 0);
    let lookups = 0;
    const creatures = byId(state.creatures);
    for (const token of state.tokens) {
      const creature = creatures.get(token.creatureId);
      if (token.sceneId !== scene.id || token.hidden || !creature) continue;
      const size = shownSize(token, creature);
      const radius = (size * scene.grid.size) / 2;
      const lights = lighting.lights.filter(
        ({ light }) =>
          distance(light.position, token.position) <=
          (light.bright + light.dim) * scene.grid.size + radius + 1,
      );
      lookups += lighting.lights.length;
      const around: Lighting = { ...lighting, lights };
      const isSeen = (point: Point) => {
        lookups += views.length;
        if (lookups > MAX_LOOKUPS) return false;
        // The light is the slow part, so first whether anything stands between.
        if (viewPoint(views, daylight, point) === null) return false;
        if (covered && exploration && hasCellAt(covered, exploration, point)) return false;
        lookups += lights.length + corners / CORNERS_PER_LIGHT;
        return viewPoint(views, around, point) !== null;
      };
      if (isTokenSeen(token, size, scene.grid.size, isSeen)) ids.add(token.id);
      if (lookups > MAX_LOOKUPS) break;
    }
    return ids;
  }

  /** The cells that these characters see now. */
  cellsInSight(state: GameState, watcherIds: readonly string[], cells: Cells): Uint8Array {
    const seen = emptyMask(cells);
    const { scene } = state;
    if (!scene || watcherIds.length === 0) return seen;
    const views = this.#viewsOf(state, scene, watcherIds);
    if (views.length === 0) return seen;
    for (const { sight } of views) fillPolygon(seen, cells, sight);
    const lit = this.#litCells(this.#placeOf(scene).lighting, cells);
    for (let i = 0; i < seen.length; i++) seen[i] = (seen[i] ?? 0) & (lit[i] ?? 0);
    for (const { darkvision } of views) fillPolygon(seen, cells, darkvision);
    return seen;
  }

  #placeOf(scene: Scene): Place {
    const last = this.#place;
    if (last?.scene === scene) return last;
    // By value, because what is saved comes back as other objects.
    const { image, walls, openings, grid, lights, zones, ambientLight } = scene;
    const wallsKey = JSON.stringify([image.width, image.height, walls, openings]);
    const lightKey = JSON.stringify([grid.size, lights, zones, ambientLight]);
    const obstacles = last?.wallsKey === wallsKey ? last.obstacles : prepareObstacles(scene);
    const lighting =
      last?.obstacles === obstacles && last.lightKey === lightKey
        ? last.lighting
        : // At night it is as dark outdoors as indoors.
          lightScene(obstacles, ambientLight === "night" ? { ...scene, zones: [] } : scene);
    return (this.#place = { scene, wallsKey, obstacles, lightKey, lighting });
  }

  /** Without those of who is blinded, unconscious or dead. */
  #viewsOf(state: GameState, scene: Scene, watcherIds: readonly string[]): CreatureView[] {
    const { obstacles } = this.#placeOf(scene);
    const creatures = byId(state.creatures);
    const looks = new Map<string, Look>();
    for (const id of watcherIds) {
      const creature = creatures.get(id);
      const token = state.tokens.find(
        ({ sceneId, creatureId, hidden }) => creatureId === id && sceneId === scene.id && !hidden,
      );
      if (!creature || !token || !contributesToPartyView(creature.markers)) continue;
      if (looks.size >= maxLooks(obstacles)) break;
      const { position } = token;
      const { darkvision } = creature;
      const key = JSON.stringify([position, darkvision, scene.grid.size]);
      const last = this.#looks.get(id);
      const isSame = last?.key === key && last.obstacles === obstacles;
      const from = { id, position, darkvision, contributes: true };
      const view = isSame ? last.view : lookFrom(obstacles, from, scene.grid.size);
      looks.set(id, { obstacles, key, view });
    }
    this.#looks = looks;
    return [...looks.values()].map(({ view }) => view);
  }

  /** Those that are not in darkness. */
  #litCells(lighting: Lighting, cells: Cells): Uint8Array {
    const last = this.#lit;
    if (last?.lighting === lighting && sameCells(last.cells, cells)) return last.mask;
    const mask = emptyMask(cells);
    if (lighting.ambientLight !== "night") {
      mask.fill(0xff);
      const indoors = emptyMask(cells);
      for (const { polygon } of lighting.zones) fillPolygon(indoors, cells, polygon);
      removeMask(mask, indoors);
    }
    for (const { lit } of lighting.lights) fillPolygon(mask, cells, lit);
    const { cellSize, columns, rows } = cells;
    this.#lit = { lighting, cells: { cellSize, columns, rows }, mask };
    return mask;
  }
}

const byId = (creatures: readonly Creature[]) => new Map(creatures.map((creature) => [creature.id, creature])); // prettier-ignore

/** Looks at places spread over the disc that the screen draws. */
function isTokenSeen(
  { position: [x, y] }: Token,
  size: number,
  gridSize: number,
  isSeen: (point: Point) => boolean,
): boolean {
  const { perSquare, min, max } = SAMPLES;
  const count = Math.min(max, Math.max(min, Math.round(size * perSquare)));
  const radius = (size * gridSize) / 2;
  const step = (2 * radius) / count;
  let seen = 0;
  for (let row = 0; row < count; row++) {
    const dy = (row + 0.5) * step - radius;
    for (let column = 0; column < count; column++) {
      const dx = (column + 0.5) * step - radius;
      if (dx * dx + dy * dy > radius * radius || !isSeen([x + dx, y + dy])) continue;
      if (++seen >= SEEN_SAMPLES) return true;
    }
  }
  return false;
}
