import { MAX_INITIATIVE, toPlayersView, type Creature, type Session, type TableState } from "@lucerna/schema"; // prettier-ignore

export type Combatant = Session["initiative"][number];

/** Where a creature goes: before another one, or at the end with null. */
export interface Place {
  readonly id: string;
  readonly before: string | null;
}

/** The order with a creature in another place. As it was, if one of the two is no longer there. */
export function moveTo(ids: readonly string[], { id, before }: Place): readonly string[] {
  if (!ids.includes(id) || id === before || (before !== null && !ids.includes(before))) return ids;
  const others = ids.filter((other) => other !== id);
  return others.toSpliced(before === null ? others.length : others.indexOf(before), 0, id);
}

/** The place at an index of the order without the creature. */
export function placeAt(ids: readonly string[], id: string, index: number): Place {
  return { id, before: ids.filter((other) => other !== id)[Math.max(index, 0)] ?? null };
}

/**
 * What a new order does to the round that is going on, as the turn stays with its creature: who has not had
 * its turn and is now before it, and who has had it and is now after.
 */
export function findEffects(
  before: readonly string[],
  after: readonly string[],
  turnId: string | undefined,
): { skipped: string[]; again: string[] } {
  if (turnId === undefined) return { skipped: [], again: [] };
  const hasActed = (ids: readonly string[], id: string) => ids.indexOf(id) < ids.indexOf(turnId);
  const moved = after.filter(
    (id) => id !== turnId && before.includes(id) && hasActed(before, id) !== hasActed(after, id),
  );
  return {
    skipped: moved.filter((id) => hasActed(after, id)),
    again: moved.filter((id) => !hasActed(after, id)),
  };
}

/** Null for an empty text, and undefined if it is not a result. */
export function parseResult(text: string): number | null | undefined {
  const plain = text.trim().replace("\u2212", "-");
  if (plain === "") return null;
  if (!/^[+-]?\d+$/.test(plain)) return undefined;
  // Without a negative zero.
  const result = Number(plain) + 0;
  return Math.abs(result) <= MAX_INITIATIVE ? result : undefined;
}

/** The next one that waits for a result, from the first again after the last. */
export function nextWithoutResult(
  initiative: readonly Combatant[],
  id: string,
): string | undefined {
  const index = initiative.findIndex(({ creatureId }) => creatureId === id);
  return [...initiative.slice(index + 1), ...initiative.slice(0, Math.max(index, 0))].find(
    ({ result }) => result === null,
  )?.creatureId;
}

const rollDie = () => 1 + Math.floor(Math.random() * 20);

/** With `isShared`, the monsters of the same template have the same die, each with its own bonus. */
export function rollInitiative(
  monsters: readonly Creature[],
  { isShared }: { isShared: boolean },
): { creatureId: string; result: number }[] {
  const dice = new Map<string, number>();
  return monsters.map((monster) => {
    const group = (isShared && monster.kind === "monster" && monster.templateId) || monster.id;
    const die = dice.get(group) ?? rollDie();
    dice.set(group, die);
    const result = die + monster.initiativeBonus;
    return {
      creatureId: monster.id,
      result: Math.min(Math.max(result, -MAX_INITIATIVE), MAX_INITIATIVE),
    };
  });
}

/** What the players know of the order. It comes from their view, so the two cannot disagree. */
export function findPlayersOrder(state: TableState): {
  ids: ReadonlySet<string>;
  /** Whose turn they see, when they see one. */
  turnId: string | undefined;
  /** Their screen does not follow the combat now. */
  isPaused: boolean;
} {
  const { session, scene, campaign, otherGeneralTips, tokens, creatures } = state;
  const isFrozen = session.visionMode === "frozen";
  // The order does not depend on what is drawn on the scene, which would take longer.
  const view = toPlayersView({
    campaign,
    otherGeneralTips,
    tokens,
    creatures,
    ...(scene && {
      scene: { ...scene, walls: [], openings: [], lights: [], zones: [], effects: [] },
    }),
    session: {
      ...session,
      curtain: { lowered: false },
      visionMode: isFrozen ? "party" : session.visionMode,
    },
  });
  const { initiative = [], turn = undefined } = view.stage === "table" ? view : {};
  return {
    ids: new Set(initiative),
    turnId: turn?.creatureId,
    isPaused: isFrozen || session.curtain.lowered,
  };
}
