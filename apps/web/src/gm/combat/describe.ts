import type { StepSummary, TableState } from "@lucerna/schema";
import type { TFunction } from "i18next";
import { findEffects } from "./model.ts";

/** More than these are counted, not named. */
const MAX_NAMES = 2;
/** Of those whose turns change. */
const MAX_LISTED = 3;

export const nameOf = ({ creatures }: Pick<TableState, "creatures">, id: string) =>
  creatures.find((creature) => creature.id === id)?.name;

/** What `undo` would take back, for the button. */
export function describeStep(t: TFunction, state: TableState, step: StepSummary): string {
  const { command, creatureIds, amount } = step;
  const names = creatureIds.flatMap((id) => nameOf(state, id) ?? []);
  const who =
    names.length === creatureIds.length && names.length <= MAX_NAMES
      ? t("gm.combat.names", { names })
      : t("gm.combat.creatures", { count: creatureIds.length });
  if (amount !== undefined) {
    if (command === "apply_damage") return t("gm.combat.steps.damageOf", { who, amount });
    if (command === "apply_healing") return t("gm.combat.steps.healingOf", { who, amount });
  }
  return t(`gm.combat.steps.${command}`, { who });
}

/** The first names, and how many others there are: a message must not cover the order. */
export function listNames(
  t: TFunction,
  state: Pick<TableState, "creatures">,
  ids: readonly string[],
): string {
  const names = ids.flatMap((id) => nameOf(state, id) ?? []);
  const others = names.length - MAX_LISTED;
  // With one more, its name takes no more room than the count.
  if (others <= 1) return t("gm.combat.names", { names });
  return t("gm.combat.names", {
    names: [...names.slice(0, MAX_LISTED), t("gm.combat.others", { count: others })],
  });
}

/** What another order does to the round that is going on. Empty if nobody loses or gains a turn. */
export function describeOrder(
  t: TFunction,
  state: TableState,
  before: readonly string[],
  after: readonly string[],
): string {
  const { turn } = state.session;
  const { skipped, again } = findEffects(before, after, turn?.creatureId);
  if (!turn || skipped.length + again.length === 0) return "";
  return [
    t("gm.combat.keepsTurn", { name: nameOf(state, turn.creatureId) }),
    skipped.length > 0 && t("gm.combat.skipped", { names: listNames(t, state, skipped) }),
    again.length > 0 && t("gm.combat.again", { names: listNames(t, state, again) }),
  ]
    .filter(Boolean)
    .join(" ");
}
