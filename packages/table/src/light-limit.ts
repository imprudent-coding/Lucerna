import { measureScene } from "@lucerna/engine";
import type { Changes, Creature, Scene, TableState, Token } from "@lucerna/schema";
import { applyChanges } from "./apply-changes.ts";
import { refuseBecause } from "./refusal.ts";
import { hasTooManyToFind, Sight } from "./sight.ts";
import { shownSize } from "./tokens.ts";

/**
 * Whether light and sight of a scene, with all its tokens, can take longer than they may. Then the last lights,
 * openings and creatures are left out, which the GM must know.
 */
export function hasTooMuchLight(state: TableState, scene: Scene, sight = new Sight()): boolean {
  // As the GM draws it, and as the server and the players' screen use it: each can be the larger one.
  const drawn = measureScene(scene);
  if (drawn.isTooMuch) return true;
  const shown = sight.shownTo(scene);
  const used = measureScene(shown.scene);
  if (!shown.isComplete || used.isTooMuch) return true;
  const looks = Math.min(drawn.looks, used.looks);
  const sources = Math.max(drawn.sources, used.sources);
  const { characters, sizes } = crowdOf(state, scene.id);
  const corners = scene.zones.reduce((sum, { polygon }) => sum + polygon.length, 0);
  return characters > looks || hasTooManyToFind(sizes, { looks: characters, sources, corners });
}

/**
 * Refuses changes that make light and sight of a scene take too long. A scene already stored like that still
 * opens, and every change that adds nothing to it is accepted.
 */
export function checkLight(before: TableState, changes: Changes, sight: Sight): void {
  const ids = new Set(listConcerned(before, changes));
  if (ids.size === 0) return;
  const after = applyChanges(before, changes);
  for (const scene of after.scenes) {
    if (!ids.has(scene.id) || !hasTooMuchLight(after, scene, sight)) continue;
    const previous = before.scenes.find(({ id }) => id === scene.id);
    const isNoMore =
      previous !== undefined &&
      sizeOf(scene) <= sizeOf(previous) &&
      placesOf(after, scene.id) <= placesOf(before, scene.id) &&
      hasTooMuchLight(before, previous);
    if (!isNoMore) throw refuseBecause("too_much_light");
  }
}

/** The scenes with other walls or lights, or with tokens that are new or of another size or kind. */
function listConcerned(before: TableState, changes: Changes): string[] {
  const scenes = new Map(before.scenes.map((scene) => [scene.id, scene]));
  const tokens = new Map(before.tokens.map((token) => [token.id, token]));
  const creatures = new Map(before.creatures.map((creature) => [creature.id, creature]));
  const grown = new Set(
    (changes.creatures ?? [])
      .filter((creature) => {
        const old = creatures.get(creature.id);
        return old && (old.kind !== creature.kind || activeSize(old) !== activeSize(creature));
      })
      .map(({ id }) => id),
  );
  return [
    ...(changes.scenes ?? []).filter((scene) => !hasSameLight(scenes.get(scene.id), scene)).map(({ id }) => id), // prettier-ignore
    ...(changes.tokens ?? []).filter((token) => tokens.get(token.id)?.size !== token.size).map(({ sceneId }) => sceneId), // prettier-ignore
    ...before.tokens
      .filter(({ creatureId }) => grown.has(creatureId))
      .map(({ sceneId }) => sceneId),
  ];
}

const activeSize = ({ appearances, activeAppearanceId }: Creature) =>
  appearances.find(({ id }) => id === activeAppearanceId)?.size;

/** The characters, who all look, and how large each token is. Also those hidden, as they can appear. */
function crowdOf({ tokens, creatures }: TableState, sceneId: string) {
  const byId = new Map(creatures.map((creature) => [creature.id, creature]));
  const here = tokens.flatMap((token): [Token, Creature][] => {
    const creature = byId.get(token.creatureId);
    return token.sceneId === sceneId && creature ? [[token, creature]] : [];
  });
  return {
    characters: here.filter(([, { kind }]) => kind === "character").length,
    sizes: here.map(([token, creature]) => shownSize(token, creature)),
  };
}

function placesOf(state: TableState, sceneId: string): number {
  const { characters, sizes } = crowdOf(state, sceneId);
  return characters + sizes.reduce((sum, size) => sum + 1 + size * size, 0);
}

/** Whatever its doors and the time of day. A secret door that is revealed is no longer wall. */
const hasSameLight = (a: Scene | undefined, b: Scene) =>
  a?.walls === b.walls &&
  a.lights === b.lights &&
  a.zones === b.zones &&
  a.image === b.image &&
  a.grid === b.grid &&
  a.openings.length === b.openings.length &&
  a.openings.every(({ type, from, to }, i) => {
    const other = b.openings[i];
    return from === other?.from && to === other.to && (type === "secret_door") === (other.type === "secret_door"); // prettier-ignore
  });

const sizeOf = ({ walls, openings, lights, zones }: Scene): number =>
  walls.reduce((sum, { points }) => sum + points.length, 0) +
  zones.reduce((sum, { polygon }) => sum + polygon.length, 0) +
  openings.length +
  lights.length;
