import { MAX_ROUNDS, type Changes, type Creature, type Session, type TableState } from "@lucerna/schema"; // prettier-ignore
import { findCreature } from "./creatures.ts";
import type { CommandOf, Outcome } from "./handlers.ts";
import { countDown, countNext, expire, skipNext } from "./markers.ts";
import { refuseBecause } from "./refusal.ts";

type Combatant = Session["initiative"][number];
type Turn = NonNullable<Session["turn"]>;

const has = (initiative: readonly Combatant[], id: string) =>
  initiative.some(({ creatureId }) => creatureId === id);

/** Those that are not the same object as in the state. */
const changedOnly = ({ creatures: before }: TableState, after: readonly Creature[]): Creature[] =>
  after.filter((creature, index) => creature !== before[index]);

/** 0 without a turn. */
const indexOfTurn = ({ initiative, turn }: Pick<Session, "initiative" | "turn">) =>
  Math.max(
    0,
    initiative.findIndex(({ creatureId }) => creatureId === turn?.creatureId),
  );

const nextRound = (round: number) => Math.min(round + 1, MAX_ROUNDS);

/** After those with the same result or a higher one, and at the end without a result. */
function insert(initiative: readonly Combatant[], combatant: Combatant): Combatant[] {
  const { result } = combatant;
  if (result === null) return [...initiative, combatant];
  const last = initiative.findLastIndex((other) => other.result !== null && other.result >= result);
  return initiative.toSpliced(last + 1, 0, combatant);
}

export function addCombatants(
  state: TableState,
  { combatants }: CommandOf<"add_combatants">,
): Changes {
  let { initiative } = state.session;
  for (const combatant of combatants) {
    findCreature(state, combatant.creatureId);
    if (!has(initiative, combatant.creatureId)) initiative = insert(initiative, combatant);
  }
  // The turn of who joins before the current one is over for this round, as if it had counted.
  const before = initiative.slice(0, indexOfTurn({ ...state.session, initiative }));
  const creatures = countNext(
    state.creatures,
    (id) => has(before, id) && !has(state.session.initiative, id),
  );
  return {
    session: { ...state.session, initiative },
    creatures: changedOnly(state, creatures),
  };
}

/** Who keeps its result keeps its place too, so the same command twice does not move anybody. */
export function setInitiative(
  state: TableState,
  { results }: CommandOf<"set_initiative">,
): Changes {
  const { initiative: before } = state.session;
  const changed = results.filter(({ creatureId, result }) => {
    findCreature(state, creatureId);
    const old = before.find((other) => other.creatureId === creatureId);
    if (!old) throw refuseBecause("changed_elsewhere", creatureId);
    return old.result !== result;
  });
  const others = before.filter(({ creatureId }) => !has(changed, creatureId));
  return { session: { ...state.session, initiative: changed.reduce(insert, others) } };
}

export function reorderInitiative(
  state: TableState,
  { creatureIds }: CommandOf<"reorder_initiative">,
): Changes {
  const { initiative } = state.session;
  const ordered = creatureIds.map((id) => {
    findCreature(state, id);
    const combatant = initiative.find(({ creatureId }) => creatureId === id);
    if (!combatant) throw refuseBecause("changed_elsewhere", id);
    return combatant;
  });
  if (ordered.length !== initiative.length) throw refuseBecause("changed_elsewhere");
  return { session: { ...state.session, initiative: ordered } };
}

export function startCombat(state: TableState): Outcome {
  const { session } = state;
  const [first] = session.initiative;
  if (session.turn) throw refuseBecause("combat_already_started");
  if (!first) throw refuseBecause("no_combatants");
  const { creatureId } = first;
  // Left by a combat that ended in the middle of a turn.
  const creatures = countNext(state.creatures, () => true);
  return {
    session: { ...session, turn: { round: 1, creatureId } },
    ...expireIn(
      state,
      countDown(creatures, (id, at) => at === "start" && id === creatureId),
    ),
  };
}

export function endCombat(state: TableState): Changes {
  const session: Session = { ...state.session, initiative: [] };
  delete session.turn;
  return { session };
}

function checkTurn({ turn }: Session, from: Turn): void {
  if (!turn) throw refuseBecause("no_combat");
  if (turn.round !== from.round || turn.creatureId !== from.creatureId) {
    throw refuseBecause("changed_elsewhere");
  }
}

/** For a step, which tells what expired. */
function expireIn(state: TableState, creatures: readonly Creature[]) {
  const after = expire(creatures);
  return { creatures: changedOnly(state, after.creatures), expired: after.expired };
}

/** The dead have their turn too, until the GM removes them. */
export function nextTurn(state: TableState, { from }: CommandOf<"next_turn">): Outcome {
  const { session } = state;
  checkTurn(session, from);
  const { initiative } = session;
  const next = initiative[initiative.findIndex(({ creatureId }) => creatureId === from.creatureId) + 1]; // prettier-ignore
  const isOver = !next;
  const creatureId = (next ?? initiative[0])?.creatureId ?? from.creatureId;
  const creatures = countDown(state.creatures, (id, at) => {
    if (!has(initiative, id)) return isOver;
    return id === (at === "end" ? from.creatureId : creatureId);
  });
  return {
    session: { ...session, turn: { round: isOver ? nextRound(from.round) : from.round, creatureId } }, // prettier-ignore
    ...expireIn(state, creatures),
  };
}

/** What the GM goes back over has already counted, so it does not count down twice. */
export function previousTurn(state: TableState, { from }: CommandOf<"previous_turn">): Changes {
  const { session } = state;
  checkTurn(session, from);
  const { initiative } = session;
  const index = initiative.findIndex(({ creatureId }) => creatureId === from.creatureId);
  const isBack = index === 0;
  if (isBack && from.round === 1) throw refuseBecause("first_turn");
  const creatureId = initiative.at(index - 1)?.creatureId ?? from.creatureId;
  const creatures = skipNext(state.creatures, (id, at) => {
    if (!has(initiative, id)) return isBack;
    return id === (at === "end" ? creatureId : from.creatureId);
  });
  return {
    session: { ...session, turn: { round: from.round - (isBack ? 1 : 0), creatureId } },
    creatures: changedOnly(state, creatures),
  };
}

/**
 * Without these creatures. If the turn was of one of them, it passes to the next one in the order, in
 * the next round if there is none, as note 0012 says.
 */
export function withoutCombatants(
  session: Session,
  gone: ReadonlySet<string>,
): { session: Session; isRoundOver: boolean } {
  const remains = ({ creatureId }: Combatant) => !gone.has(creatureId);
  const { turn, ...rest } = session;
  const initiative = session.initiative.filter(remains);
  if (initiative.length === session.initiative.length) return { session, isRoundOver: false };
  if (!turn || !gone.has(turn.creatureId)) {
    return { session: { ...session, initiative }, isRoundOver: false };
  }
  const index = session.initiative.findIndex(({ creatureId }) => creatureId === turn.creatureId);
  const next = session.initiative.slice(index).find(remains);
  const [first] = initiative;
  const creatureId = (next ?? first)?.creatureId;
  if (creatureId === undefined) return { session: { ...rest, initiative }, isRoundOver: false };
  const round = next ? turn.round : nextRound(turn.round);
  return { session: { ...rest, initiative, turn: { round, creatureId } }, isRoundOver: !next };
}

/**
 * Without these creatures, with the markers counted but still there. Out of the order, a creature counts at the
 * end of the round. If it has already counted in this one, that end must not count again.
 */
export function leaveOrder(
  state: TableState,
  gone: ReadonlySet<string>,
): { session: Session; creatures: Creature[] } {
  const before = state.session;
  const index = indexOfTurn(before);
  const ended = before.turn ? before.initiative.slice(0, index) : [];
  const started = before.turn ? before.initiative.slice(0, index + 1) : [];
  const { session, isRoundOver } = withoutCombatants(before, gone);
  const isNewTurn = session.turn?.creatureId !== before.turn?.creatureId;
  const skipped = skipNext(
    state.creatures,
    (id, at) => gone.has(id) && has(at === "end" ? ended : started, id),
  );
  const creatures = countDown(skipped, (id, at) => {
    if (!has(session.initiative, id)) return isRoundOver;
    return at === "start" && isNewTurn && id === session.turn?.creatureId;
  });
  return { session, creatures };
}

export function removeCombatants(
  state: TableState,
  { creatureIds }: CommandOf<"remove_combatants">,
): Outcome {
  for (const id of creatureIds) findCreature(state, id);
  const gone = new Set(creatureIds.filter((id) => has(state.session.initiative, id)));
  if (gone.size === 0) return {};
  const { session, creatures } = leaveOrder(state, gone);
  return { session, ...expireIn(state, creatures) };
}
