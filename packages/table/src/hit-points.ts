import type { Changes, Creature, HitPoints, TableState } from "@lucerna/schema";
import { findCreature } from "./creatures.ts";
import type { CommandOf } from "./handlers.ts";
import {
  bringBack,
  findDying,
  isDead,
  kill,
  knockDown,
  wakeUp,
  withDeathSaves,
  withoutOneLevel,
} from "./markers.ts";
import { refuseBecause } from "./refusal.ts";

// The rules are those of the 2014 edition. Where they leave room, see docs/decisions/0013.

/** Changes each of these creatures, or refuses them all if one is missing. */
const changeEach = (
  state: TableState,
  ids: readonly string[],
  change: (creature: Creature) => Creature,
): Changes => ({ creatures: ids.map((id) => change(findCreature(state, id))) });

export const applyDamage = (
  state: TableState,
  { creatureIds, amount }: CommandOf<"apply_damage">,
): Changes => changeEach(state, creatureIds, (creature) => damage(creature, amount));

function damage(creature: Creature, amount: number): Creature {
  const { kind, markers, hitPoints: before } = creature;
  if (isDead(markers)) return creature;
  const absorbed = Math.min(before.temporary, amount);
  const rest = amount - absorbed;
  const current = Math.max(0, before.current - rest);
  const hitPoints: HitPoints = { ...before, current, temporary: before.temporary - absorbed };
  if (current > 0) return { ...creature, hitPoints };

  const dying = findDying(markers);
  const isKilled = (kind === "monster" && !dying) || rest - before.current >= before.max;
  if (isKilled) return { ...creature, hitPoints, markers: kill(markers) };
  const saves = dying?.type === "down" ? dying.deathSaves : { successes: 0, failures: 0 };
  const deathSaves = { ...saves, failures: saves.failures + (before.current === 0 ? 1 : 0) };
  const down =
    dying?.type === "down"
      ? { ...dying, deathSaves }
      : { type: "down" as const, visibility: dying?.visibility ?? "everyone", deathSaves };
  return { ...creature, hitPoints, markers: withDeathSaves(markers, down) };
}

export const applyHealing = (
  state: TableState,
  { creatureIds, amount }: CommandOf<"apply_healing">,
): Changes =>
  changeEach(state, creatureIds, (creature) => {
    const { hitPoints, markers } = creature;
    if (isDead(markers)) return creature;
    const current = Math.min(hitPoints.max, hitPoints.current + amount);
    return { ...creature, hitPoints: { ...hitPoints, current }, markers: wakeUp(markers) };
  });

/** By hand, so it also brings back who is dead. */
export const setHitPoints = (
  state: TableState,
  { creatureId, current }: CommandOf<"set_hit_points">,
): Changes =>
  changeEach(state, [creatureId], (creature) => {
    const { kind, markers, hitPoints: before } = creature;
    const changed = { ...creature, hitPoints: { ...before, current } };
    if (current > 0) return { ...changed, markers: bringBack(markers) };
    if (before.current === 0 || isDead(markers)) return changed;
    const deathSaves = { successes: 0, failures: 0 };
    const down = { type: "down", visibility: "everyone", deathSaves } as const;
    return { ...changed, markers: kind === "monster" ? kill(markers) : knockDown(markers, down) };
  });

export const setTemporaryHitPoints = (
  state: TableState,
  { creatureIds, amount }: CommandOf<"set_temporary_hit_points">,
): Changes =>
  changeEach(state, creatureIds, (creature) => ({
    ...creature,
    hitPoints: { ...creature.hitPoints, temporary: amount },
  }));

export const setDeathSaves = (
  state: TableState,
  { creatureId, successes, failures }: CommandOf<"set_death_saves">,
): Changes =>
  changeEach(state, [creatureId], (creature) => {
    const dying = findDying(creature.markers);
    if (dying?.type !== "down") throw refuseBecause("not_down", creatureId);
    const deathSaves = { successes, failures };
    return { ...creature, markers: withDeathSaves(creature.markers, { ...dying, deathSaves }) };
  });

/** With all the uses of the cards that recover with this rest. */
export const recoverCards = <Owner extends Pick<Creature, "quickCards">>(
  owner: Owner,
  rest: "short_rest" | "long_rest",
): Owner => ({
  ...owner,
  quickCards: owner.quickCards.map((card) =>
    card.uses && (rest === "long_rest" || card.uses.recovery === rest)
      ? { ...card, uses: { ...card.uses, remaining: card.uses.max } }
      : card,
  ),
});

export const takeRest = (
  state: TableState,
  { creatureIds, rest }: CommandOf<"take_rest">,
): Changes =>
  changeEach(state, creatureIds, (creature) => {
    const { hitPoints, markers } = creature;
    if (isDead(markers)) return creature;
    if (rest === "short_rest") return recoverCards(creature, rest);
    if (hitPoints.current === 0) return creature;
    return {
      ...recoverCards(creature, rest),
      hitPoints: { ...hitPoints, current: hitPoints.max, temporary: 0 },
      markers: withoutOneLevel(markers),
    };
  });
