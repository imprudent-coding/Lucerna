import {
  cutOpenings,
  lightScene,
  lookFrom,
  prepareObstacles,
  type Creature,
  type CreatureView,
  type CutWalls,
  type Lighting,
  type Obstacles,
  type Point,
} from "@lucerna/engine";
import { generateMap } from "@lucerna/engine/mapgen";
import type { AmbientLight, VttScene } from "@lucerna/schema";

/** In squares. */
export const DARKVISION_RANGE = 12;

/**
 * A generated map and all that the engine computed from it. It never changes: each function below
 * returns a new one, and keeps the same object for every part that did not need computing again.
 */
export interface World {
  readonly scene: VttScene;
  /** Walls and openings as drawn. Opening a door does not change it. */
  readonly cut: CutWalls;
  readonly ambientLight: AmbientLight;
  readonly obstacles: Obstacles;
  readonly lighting: Lighting;
  /** One for each character, in order. */
  readonly views: readonly CreatureView[];
}

export function createWorld(seed: number): World {
  const { scene, characters } = generateMap({ seed });
  const ambientLight = "night";
  const obstacles = prepareObstacles(scene);
  return {
    scene,
    cut: cutOpenings(scene.walls, scene.openings),
    ambientLight,
    obstacles,
    lighting: lightScene(obstacles, { ...scene, ambientLight }),
    views: characters.map((position, i) => {
      const darkvision = i % 2 === 0 ? DARKVISION_RANGE : 0;
      const creature: Creature = { id: `c${i + 1}`, position, darkvision, contributes: true };
      return lookFrom(obstacles, creature, scene.grid.size);
    }),
  };
}

export function setAmbientLight(world: World, ambientLight: AmbientLight): World {
  const lighting = lightScene(world.obstacles, { ...world.scene, ambientLight });
  return { ...world, ambientLight, lighting };
}

export function changeCharacter(
  world: World,
  id: string,
  changes: Partial<Omit<Creature, "id">>,
): World {
  const views = world.views.map((view) =>
    view.creature.id === id
      ? lookFrom(world.obstacles, { ...view.creature, ...changes }, world.scene.grid.size)
      : view,
  );
  return { ...world, views };
}

/** Moves the center of a token, which stays inside the map. */
export function moveCharacter(world: World, id: string, [x, y]: Point): World {
  const { width, height } = world.scene.image;
  const position: Point = [Math.min(width, Math.max(0, x)), Math.min(height, Math.max(0, y))];
  return changeCharacter(world, id, { position });
}

/** Opens or closes a door. Any other opening stays as it is. */
export function toggleDoor(world: World, id: string): World {
  const isDoor = world.scene.openings.some((opening) => opening.id === id && isToggleable(opening));
  if (!isDoor) return world;
  const openings = world.scene.openings.map((opening) =>
    opening.id === id && opening.type === "door"
      ? { ...opening, state: opening.state === "open" ? ("closed" as const) : ("open" as const) }
      : opening,
  );
  const scene = { ...world.scene, openings };
  const obstacles = prepareObstacles(scene);
  return {
    ...world,
    scene,
    obstacles,
    lighting: lightScene(obstacles, { ...scene, ambientLight: world.ambientLight }),
    views: world.views.map(({ creature }) => lookFrom(obstacles, creature, scene.grid.size)),
  };
}

/** A secret door is not: until the GM turns it into a door, it is a wall. */
export function isToggleable({ type }: { type: string }): boolean {
  return type === "door";
}
