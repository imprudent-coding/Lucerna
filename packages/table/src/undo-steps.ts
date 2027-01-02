import {
  decodeMask,
  encodeMask,
  parseEntity,
  stepSummarySchema,
  undoStepSchema,
  type Changes,
  type Command,
  type Creature,
  type Exploration,
  type StepSummary,
  type TableState,
  type UndoStep,
} from "@lucerna/schema";
import { addMask, sameCells } from "./cells.ts";
import { withoutCombatants } from "./combat.ts";
import type { CommandContext, StepHistory } from "./context.ts";
import { withFog } from "./fog.ts";
import type { CommandOf, Notices } from "./handlers.ts";
import { Refusal, refuseBecause } from "./refusal.ts";
import { isSame } from "./same.ts";

type Before = UndoStep["before"];
type CreatureBefore = NonNullable<Before["creatures"]>[number];

function historyOf({ history }: CommandContext): StepHistory {
  if (!history) throw new Error("This command needs the history of the steps");
  return history;
}

/** What the windows know of a step. */
export function summarizeStep(step: UndoStep): StepSummary {
  const { id, command, creatureIds, amount, concentrationChecks, expired } = step;
  return {
    id,
    command,
    creatureIds,
    ...(amount !== undefined && { amount }),
    ...(concentrationChecks && { concentrationChecks }),
    expired,
  };
}

/**
 * The step that takes these changes back. Nothing if the command is not one of those that can be undone, or
 * changed nothing of what a step keeps.
 */
export function makeStep(
  state: TableState,
  command: Command,
  changes: Changes,
  { expired, concentrationChecks }: Notices,
  context: CommandContext,
): UndoStep | undefined {
  const type = stepSummarySchema.shape.command.safeParse(command.type);
  if (!type.success) return undefined;
  const old = new Map(state.creatures.map((creature) => [creature.id, creature]));
  const creatures = (changes.creatures ?? []).flatMap((after) => {
    const before = old.get(after.id);
    return before ? (creatureBefore(before, after) ?? []) : [];
  });
  const combat = changes.session && combatBefore(state.session, changes.session);
  const fog = fogBefore(state, command, changes);
  if (creatures.length === 0 && !combat && !fog) return undefined;

  const step: UndoStep = {
    id: historyOf(context).revision + 1,
    command: type.data,
    creatureIds: listCreatures(command, changes),
    ...("amount" in command && { amount: command.amount }),
    ...(concentrationChecks.length > 0 && { concentrationChecks }),
    expired,
    before: {
      ...(creatures.length > 0 && { creatures }),
      ...(combat && { combat }),
      ...(fog && { fog }),
    },
  };
  const result = parseEntity(undoStepSchema, step);
  if (result.ok) return step;
  const { errors, truncated } = result;
  throw new Refusal({ code: "invalid_message", params: { errors, truncated } });
}

function creatureBefore(before: Creature, after: Creature): CreatureBefore | undefined {
  const { id: creatureId, hitPoints, markers } = before;
  const uses = before.quickCards.flatMap(({ id, uses }) => {
    const now = after.quickCards.find((card) => card.id === id)?.uses;
    return uses && now && uses.remaining !== now.remaining
      ? [{ cardId: id, remaining: uses.remaining }]
      : [];
  });
  const changed = {
    ...(!isSame(hitPoints, after.hitPoints) && { hitPoints }),
    ...(!isSame(markers, after.markers) && { markers }),
    ...(uses.length > 0 && { uses }),
  };
  return Object.keys(changed).length > 0 ? { creatureId, ...changed } : undefined;
}

function combatBefore(
  { initiative, turn }: TableState["session"],
  after: TableState["session"],
): Before["combat"] {
  if (isSame([initiative, turn], [after.initiative, after.turn])) return undefined;
  return { initiative, ...(turn && { turn }) };
}

/** Of the masks, those that the command itself changed: any command can make the party explore. */
function fogBefore(
  state: TableState,
  command: Command,
  { explorations = [] }: Changes,
): Before["fog"] {
  if (!("sceneId" in command)) return undefined;
  const after = explorations.find(({ sceneId }) => sceneId === command.sceneId);
  if (!after) return undefined;
  const { sceneId, cellSize, columns, rows, seen, covered, revealed } = after;
  const before = state.explorations.find((exploration) => exploration.sceneId === sceneId);
  const changed = {
    ...(covered !== before?.covered && { covered: before?.covered ?? null }),
    ...(revealed !== before?.revealed && { revealed: before?.revealed ?? null }),
    ...(command.type === "clear_exploration" && before && seen !== before.seen && { seen: before.seen }), // prettier-ignore
  };
  if (Object.keys(changed).length === 0) return undefined;
  return { sceneId, cellSize, columns, rows, ...changed };
}

/** Whom the command was about: with a new turn, who has it. */
function listCreatures(command: Command, { session }: Changes): string[] {
  switch (command.type) {
    case "start_combat":
    case "next_turn":
    case "previous_turn":
      return session?.turn ? [session.turn.creatureId] : [];
    case "add_combatants":
      return command.combatants.map(({ creatureId }) => creatureId);
    case "set_initiative":
      return command.results.map(({ creatureId }) => creatureId);
    case "reorder_initiative":
      return [];
  }
  if ("creatureIds" in command) return command.creatureIds;
  return "creatureId" in command ? [command.creatureId] : [];
}

/** Gives back what the last step changed, to the creatures that still exist. */
export function undo(
  state: TableState,
  { stepId }: CommandOf<"undo">,
  context: CommandContext,
): Changes {
  const [step, previous] = historyOf(context).readLast(2);
  if (step?.id !== stepId) throw refuseBecause("changed_elsewhere");
  const { creatures = [], combat, fog } = step.before;
  const byId = new Map(state.creatures.map((creature) => [creature.id, creature]));
  return {
    creatures: creatures.flatMap(({ creatureId, ...before }) => {
      const creature = byId.get(creatureId);
      return creature ? restore(creature, before) : [];
    }),
    ...(combat && { session: restoreCombat(state, combat, byId) }),
    ...(fog && { explorations: restoreFog(state, fog) }),
    lastStep: previous ? summarizeStep(previous) : null,
  };
}

function restore(
  creature: Creature,
  { hitPoints, markers, uses = [] }: Omit<CreatureBefore, "creatureId">,
): Creature {
  return {
    ...creature,
    hitPoints: hitPoints ?? creature.hitPoints,
    markers: markers ?? creature.markers,
    quickCards: creature.quickCards.map((card) => {
      const old = uses.find(({ cardId }) => cardId === card.id);
      // The card can have been edited since.
      if (!old || !card.uses) return card;
      return { ...card, uses: { ...card.uses, remaining: Math.min(old.remaining, card.uses.max) } };
    }),
  };
}

/** Nothing if the cells are other ones now, as after another image. */
function restoreFog(state: TableState, before: NonNullable<Before["fog"]>): Exploration[] {
  const exploration = state.explorations.find(({ sceneId }) => sceneId === before.sceneId);
  if (!exploration || !sameCells(exploration, before)) return [];
  const { covered = exploration.covered, revealed = exploration.revealed } = before;
  const restored = withFog(exploration, {
    covered: covered ?? undefined,
    revealed: revealed ?? undefined,
  });
  if (before.seen === undefined) return [restored];
  const seen = decodeMask(exploration.seen);
  addMask(seen, decodeMask(before.seen));
  return [{ ...restored, seen: encodeMask(seen) }];
}

function restoreCombat(
  state: TableState,
  { initiative, turn }: NonNullable<Before["combat"]>,
  byId: ReadonlyMap<string, Creature>,
): TableState["session"] {
  const session = { ...state.session, initiative };
  if (turn) session.turn = turn;
  else delete session.turn;
  const gone = initiative.map(({ creatureId }) => creatureId).filter((id) => !byId.has(id));
  return withoutCombatants(session, new Set(gone)).session;
}
