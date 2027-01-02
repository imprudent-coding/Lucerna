import {
  encodeMask,
  listWatchers,
  MAX_KNOWN_CREATURES,
  type Exploration,
  type GameState,
  type Session,
} from "@lucerna/schema";
import { addMask, newExploration, readMask, removeMask } from "./cells.ts";
import type { Sight } from "./sight.ts";

export interface Observed<State> {
  /** With what the players learn from it. The same object if that is nothing new. */
  readonly state: State;
  /** What the players see now. Nothing under the curtain or while the screen is frozen. */
  readonly tokenIds: ReadonlySet<string>;
}

/**
 * What the players learn by looking at a state: the monsters that they see, and the places that the party
 * explores. Applied to its own result it changes nothing, so a view never depends on how the state was reached.
 */
export function observe<State extends GameState>(state: State, sight: Sight): Observed<State> {
  const met = meetMonsters(state, sight);
  return { ...met, state: explore(met.state, sight) };
}

/** Without the places explored, which a view with the mode `everything` does not have. */
export function meetMonsters<State extends GameState>(state: State, sight: Sight): Observed<State> {
  let current = forgetHidden(state);
  if (!canLook(current)) {
    return { state: current, tokenIds: new Set() };
  }
  for (;;) {
    const tokenIds = listInSight(current, sight);
    const next = meet(current, tokenIds);
    // A monster now known can have the turn, and then other characters look.
    if (next === current) return { state: current, tokenIds };
    current = next;
  }
}

/** Under the curtain and while the screen is frozen, the players learn nothing. */
const canLook = ({ scene, session: { sceneId, curtain, visionMode } }: GameState): boolean =>
  scene !== undefined && scene.id === sceneId && !curtain.lowered && visionMode !== "frozen";

const withKnown = <State extends GameState>(state: State, knownCreatureIds: string[]): State => {
  const session: Session = { ...state.session, knownCreatureIds };
  return { ...state, session };
};

/** Without the monsters that the GM hid or took away. Also while the players see nothing of it. */
function forgetHidden<State extends GameState>(state: State): State {
  const { knownCreatureIds, sceneId } = state.session;
  const visible = new Set(
    state.tokens
      .filter((token) => token.sceneId === sceneId && !token.hidden)
      .map(({ creatureId }) => creatureId),
  );
  const known = knownCreatureIds.filter((id) => visible.has(id));
  return known.length === knownCreatureIds.length ? state : withKnown(state, known);
}

function listInSight(state: GameState, sight: Sight): Set<string> {
  const { session, tokens } = state;
  if (session.visionMode !== "everything") {
    return sight.tokensInSight(state, listWatchers(state).creatureIds);
  }
  const shown = tokens.filter(({ sceneId, hidden }) => sceneId === session.sceneId && !hidden);
  return new Set(shown.map(({ id }) => id));
}

function meet<State extends GameState>(state: State, tokenIds: ReadonlySet<string>): State {
  const { knownCreatureIds } = state.session;
  const known = new Set(knownCreatureIds);
  const seen = new Set(
    state.tokens.filter(({ id }) => tokenIds.has(id)).map(({ creatureId }) => creatureId),
  );
  const met = state.creatures
    .filter(({ id, kind }) => kind === "monster" && seen.has(id) && !known.has(id))
    .map(({ id }) => id)
    .slice(0, MAX_KNOWN_CREATURES - known.size);
  return met.length === 0 ? state : withKnown(state, [...knownCreatureIds, ...met]);
}

/**
 * Only what the screen shows is explored: nothing under the fog of the GM, and with `active_only` nothing that
 * only the others see. With `everything` there is no fog, and it is what the party sees.
 */
function explore<State extends GameState>(state: State, sight: Sight): State {
  const { scene, session } = state;
  if (!scene || !canLook(state)) return state;
  const looking =
    session.visionMode === "everything"
      ? { ...state, session: { ...session, visionMode: "party" as const } }
      : state;
  const watcherIds = listWatchers(looking).creatureIds;
  if (watcherIds.length === 0) return state;
  const before = state.exploration ?? newExploration(scene.id, scene.image);
  const now = sight.cellsInSight(state, watcherIds, before);
  const covered = readMask(before.covered);
  if (covered) removeMask(now, covered);
  const seen = readMask(before.seen);
  if (!seen || now.every((byte, index) => (byte & ~(seen[index] ?? 0)) === 0)) return state;
  addMask(seen, now);
  const exploration: Exploration = { ...before, seen: encodeMask(seen) };
  return { ...state, exploration };
}
