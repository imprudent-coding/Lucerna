import type { Changes, TableState } from "@lucerna/schema";

/**
 * The state after some changes. What did not change is the same object as before. A client that
 * receives changes uses this too.
 */
export function applyChanges(state: TableState, changes: Changes): TableState {
  const { deleted = {} } = changes;
  const byId = ({ id }: { id: string }) => id;
  const byScene = ({ sceneId }: { sceneId: string }) => sceneId;
  const session = changes.session ?? state.session;
  const scenes = merge(state.scenes, changes.scenes, deleted.scenes, byId);
  const explorations = merge(state.explorations, changes.explorations, deleted.explorations, byScene); // prettier-ignore
  const lastStep = changes.lastStep === undefined ? state.lastStep : changes.lastStep;
  return {
    ...(lastStep && { lastStep }),
    campaign: changes.campaign ?? state.campaign,
    otherGeneralTips: state.otherGeneralTips,
    session,
    scene: scenes.find(({ id }) => id === session.sceneId),
    exploration: explorations.find(({ sceneId }) => sceneId === session.sceneId),
    scenes,
    explorations,
    tokens: merge(state.tokens, changes.tokens, deleted.tokens, byId),
    creatures: merge(state.creatures, changes.creatures, deleted.creatures, byId),
    monsterTemplates: merge(
      state.monsterTemplates,
      changes.monsterTemplates,
      deleted.monsterTemplates,
      byId,
    ),
  };
}

/** New items go at the end, as they do in the storage. */
function merge<Item>(
  items: Item[],
  changed: readonly Item[] = [],
  deleted: readonly string[] = [],
  idOf: (item: Item) => string,
): Item[] {
  if (changed.length === 0 && deleted.length === 0) return items;
  const replacements = new Map(changed.map((item) => [idOf(item), item]));
  const gone = new Set(deleted);
  const old = new Set(items.map(idOf));
  return [
    ...items.map((item) => replacements.get(idOf(item)) ?? item),
    ...[...replacements.values()].filter((item) => !old.has(idOf(item))),
  ].filter((item) => !gone.has(idOf(item)));
}
