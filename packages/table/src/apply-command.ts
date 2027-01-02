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
  type UndoStep,
} from "@lucerna/schema";
import { applyChanges } from "./apply-changes.ts";
import type { CommandContext } from "./context.ts";
import { HANDLERS, type Outcome } from "./handlers.ts";
import { checkLight } from "./light-limit.ts";
import { observe } from "./observe.ts";
import { Refusal } from "./refusal.ts";
import { isSame } from "./same.ts";
import { Sight } from "./sight.ts";
import { makeStep, summarizeStep } from "./undo-steps.ts";

export type HistoryChange = { added: UndoStep } | { undoneId: number };

export type ApplyResult =
  | {
      ok: true;
      /** The same object as before if nothing changed. */
      state: TableState;
      /** All that differs, with the consequences. Empty if nothing changed. */
      changes: Changes;
      /** Ids of the entities in `changes` that are new, in the order of the command. */
      createdIds: string[];
      /** What to do with the history of the steps, together with the changes. */
      history?: HistoryChange;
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
    const handler = HANDLERS[command.type] as (...args: unknown[]) => Outcome;
    const {
      expired = [],
      concentrationChecks = [],
      lastStep,
      ...outcome
    } = handler(state, command, context);
    const requested = findDifferences(state, outcome);
    const sight = context.sight ?? new Sight();
    checkLight(state, requested, sight);
    const differences = withObserved(state, requested, sight);
    const step = makeStep(state, command, differences, { expired, concentrationChecks }, context);
    const changes: Changes = {
      ...differences,
      ...(lastStep !== undefined && { lastStep }),
      ...(step && { lastStep: summarizeStep(step) }),
    };
    if (Object.keys(changes).length === 0) return { ok: true, state, changes, createdIds: [] };
    return {
      ok: true,
      state: applyChanges(state, changes),
      changes,
      createdIds: listCreated(state, changes),
      ...(step && { history: { added: step } }),
      ...(command.type === "undo" && { history: { undoneId: command.stepId } }),
    };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, error: error.error };
    throw error;
  }
}

/**
 * With what the players learn from the new state, so that it is saved with the command and no view is ever
 * made from a state in between.
 */
function withObserved(before: TableState, changes: Changes, sight: Sight): Changes {
  const after = applyChanges(before, changes);
  const { state } = observe(after, sight);
  if (state === after) return changes;
  const { session, exploration } = state;
  const { explorations = [], ...others } = changes;
  delete others.session;
  const all = explorations.filter(({ sceneId }) => sceneId !== exploration?.sceneId);
  // Compared again with the state before: what was cleared and is still seen has not changed.
  const learned = { session, explorations: exploration ? [...all, exploration] : all };
  return { ...others, ...findDifferences(before, learned) };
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
    if (previous && isSame(previous, entity)) return false;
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
