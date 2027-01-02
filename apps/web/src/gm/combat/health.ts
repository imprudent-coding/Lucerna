import { contributesToPartyView, listWatchers, MAX_HIT_POINTS, type Creature, type StatusMarker, type TableState } from "@lucerna/schema"; // prettier-ignore
import type { TFunction } from "i18next";
import { summarize } from "../../markers/seriousness.ts";
import { listNames } from "./describe.ts";

export type HitPointsChange =
  | { readonly kind: "damage" | "healing"; readonly amount: number }
  | { readonly kind: "exact"; readonly value: number };

/** `-8` is damage, `+5` healing, and `12` or `=12` the exact value. Undefined if it is none of these. */
export function parseHitPoints(text: string): HitPointsChange | undefined {
  const [, sign, digits] = /^([+=-]?)\s*(\d{1,9})$/.exec(text.trim().replace("\u2212", "-")) ?? [];
  const amount = Number(digits);
  if (digits === undefined || amount > MAX_HIT_POINTS) return undefined;
  if (sign === "" || sign === "=") return { kind: "exact", value: amount };
  if (amount === 0) return undefined;
  return { kind: sign === "-" ? "damage" : "healing", amount };
}

const vitalOf = ({ creatures }: TableState, id: string) => {
  const creature = creatures.find((other) => other.id === id);
  return creature && summarize(creature.markers).vital;
};

const pointsOf = ({ creatures }: TableState, id: string) =>
  creatures.find((other) => other.id === id)?.hitPoints.current;

/** Who died, fell, became stable or got up again. Empty if nobody did. */
export function describeHealth(t: TFunction, before: TableState, after: TableState): string {
  const changed = after.creatures.filter(({ id }) => vitalOf(before, id) !== vitalOf(after, id));
  return (["dead", "down", "stable", "up"] as const)
    .flatMap((state) => {
      const ids = changed
        .filter(({ id }) => (vitalOf(after, id) ?? "up") === state)
        .map(({ id }) => id);
      // Without hit points, who is no longer dead cannot do anything yet.
      if (ids.length === 0 || (state === "up" && ids.some((id) => pointsOf(after, id) === 0))) {
        return [];
      }
      return t(`gm.combat.health.${state}`, { names: listNames(t, after, ids), count: ids.length });
    })
    .join(" ");
}

/** The characters that the players look through, whenever it is their turn to be seen. */
function findSeeing(state: TableState): Set<string> {
  const { session } = state;
  if (session.visionMode === "everything") return new Set();
  const { creatureIds } = listWatchers({ ...state, session: { ...session, visionMode: "party" } });
  const canSee = ({ id, markers }: Creature) => creatureIds.includes(id) && contributesToPartyView(markers); // prettier-ignore
  return new Set(state.creatures.filter(canSee).map(({ id }) => id));
}

/**
 * A marker for the GM only still takes away what its creature sees, so the players notice. Empty if nothing that
 * they see changes.
 */
export function describeLostView(
  t: TFunction,
  before: TableState,
  after: TableState,
  { visibility }: Pick<StatusMarker, "visibility">,
): string {
  if (visibility === "everyone") return "";
  const still = findSeeing(after);
  const lost = [...findSeeing(before)].filter((id) => !still.has(id));
  if (lost.length === 0) return "";
  return t("gm.combat.lostView", { names: listNames(t, after, lost), count: lost.length });
}

/** Whether the players look through one of these now: then the warning is worth giving before. */
export const hasSeeing = (state: TableState, ids: readonly string[]): boolean => {
  const seeing = findSeeing(state);
  return ids.some((id) => seeing.has(id));
};
