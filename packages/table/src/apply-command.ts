import {
  campaignSchema,
  creatureSchema,
  explorationSchema,
  monsterTemplateSchema,
  parseEntity,
  sceneSchema,
  sessionSchema,
  tokenSchema,
  type Changes,
  type Command,
  type ProtocolError,
  type TableState,
} from "@lucerna/schema";
import { applyChanges } from "./apply-changes.ts";
import type { CommandContext } from "./context.ts";
import { HANDLERS } from "./handlers.ts";
import { Refusal } from "./refusal.ts";

export type ApplyResult =
  | {
      ok: true;
      /** The same object as before if nothing changed. */
      state: TableState;
      /** All that differs, with the consequences. Empty if nothing changed. */
      changes: Changes;
      /** Ids of the entities in `changes` that are new, in the order of the command. */
      createdIds: string[];
    }
  | { ok: false; error: ProtocolError };

/**
 * Applies a command read by `parseCommand` to the state of a table. The state is not modified, and
 * what does not change stays the same object. It does not know who sent the command: `canSend` does.
 */
export function applyCommand(
  state: TableState,
  command: Command,
  context: CommandContext,
): ApplyResult {
  try {
    const handler = HANDLERS[command.type] as (...args: unknown[]) => Changes;
    const changes = findDifferences(state, handler(state, command, context));
    if (Object.keys(changes).length === 0) return { ok: true, state, changes, createdIds: [] };
    return {
      ok: true,
      state: applyChanges(state, changes),
      changes,
      createdIds: listCreated(state, changes),
    };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.error };
    throw error;
  }
}

/** Leaves out what stays the same, and refuses what does not follow its schema. */
function findDifferences(state: TableState, changes: Changes): Changes {
  const byId = ({ id }: { id: string }) => id;
  const campaign = checkChanged(campaignSchema, [state.campaign], [changes.campaign], byId)[0];
  const session = checkChanged(sessionSchema, [state.session], [changes.session], byId)[0];
  const lists = {
    scenes: checkChanged(sceneSchema, state.scenes, changes.scenes, byId),
    creatures: checkChanged(creatureSchema, state.creatures, changes.creatures, byId),
    monsterTemplates: checkChanged(
      monsterTemplateSchema,
      state.monsterTemplates,
      changes.monsterTemplates,
      byId,
    ),
    tokens: checkChanged(tokenSchema, state.tokens, changes.tokens, byId),
    explorations: checkChanged(
      explorationSchema,
      state.explorations,
      changes.explorations,
      ({ sceneId }) => sceneId,
    ),
  };
  const deleted = withoutEmpty(changes.deleted ?? {});
  return {
    ...(campaign && { campaign }),
    ...(session && { session }),
    ...withoutEmpty(lists),
    ...(Object.keys(deleted).length > 0 && { deleted }),
  };
}

function checkChanged<Entity extends object>(
  schema: Parameters<typeof parseEntity<Entity>>[0],
  before: readonly Entity[],
  after: readonly (Entity | undefined)[] = [],
  idOf: (entity: Entity) => string,
): Entity[] {
  if (after.length === 0) return [];
  const old = new Map(before.map((entity) => [idOf(entity), entity]));
  return after.filter((entity): entity is Entity => {
    if (!entity) return false;
    const previous = old.get(idOf(entity));
    if (previous && JSON.stringify(previous) === JSON.stringify(entity)) return false;
    const result = parseEntity(schema, entity);
    if (result.ok) return true;
    const { errors, truncated } = result;
    throw new Refusal({ code: "invalid_message", params: { errors, truncated } });
  });
}

function withoutEmpty<Lists extends Record<string, readonly unknown[]>>(
  lists: Partial<Lists>,
): Partial<Lists> {
  const entries = Object.entries<readonly unknown[] | undefined>(lists);
  return Object.fromEntries(
    entries.filter(([, list]) => list && list.length > 0),
  ) as Partial<Lists>;
}

function listCreated(state: TableState, changes: Changes): string[] {
  return (["scenes", "creatures", "monsterTemplates", "tokens"] as const).flatMap((kind) => {
    const old = new Set(state[kind].map(({ id }) => id));
    return (changes[kind] ?? []).map(({ id }) => id).filter((id) => !old.has(id));
  });
}
