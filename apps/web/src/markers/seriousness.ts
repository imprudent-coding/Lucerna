import type { PlayersView } from "@lucerna/schema";
import type { Mark } from "./icons.ts";

/** As many icons as a token shows. */
export const MAX_ICONS = 4;

/** The most serious first. What ends a fight comes before what makes it harder. */
const ORDER = [
  "dead",
  "down",
  "stable",
  "unconscious",
  "petrified",
  "paralyzed",
  "stunned",
  "incapacitated",
  "blinded",
  "restrained",
  "frightened",
  "exhaustion",
  "charmed",
  "grappled",
  "poisoned",
  "invisible",
  "prone",
  "custom",
  "deafened",
  "wounded",
  "concentration",
];

const nameOf = (mark: Mark) => (mark.type === "condition" ? mark.condition : mark.type);

export const bySeriousness = <Item extends Mark>(marks: readonly Item[]): Item[] =>
  marks.toSorted((a, b) => ORDER.indexOf(nameOf(a)) - ORDER.indexOf(nameOf(b)));

/** The state at 0 hit points, which changes the whole token. */
export type VitalState = "down" | "stable" | "dead";

const isVital = (type: Mark["type"]): type is VitalState =>
  type === "down" || type === "stable" || type === "dead";

/** What a token or a row shows of a creature. */
export interface Condition<Item extends Mark = Mark> {
  readonly vital: VitalState | null;
  readonly isProne: boolean;
  /** At most `MAX_ICONS`. */
  readonly icons: readonly Item[];
  /** How many others there are. */
  readonly others: number;
}

/**
 * Who is at 0 hit points is also unconscious and prone. Those two icons would only take the place of something
 * that is not known already.
 */
export function summarize<Item extends Mark>(marks: readonly Item[]): Condition<Item> {
  const vital = marks.map(({ type }) => type).find(isVital) ?? null;
  const has = (name: string) => marks.some((mark) => nameOf(mark) === name);
  const shown = bySeriousness(marks).filter(
    (mark) => vital === null || !["unconscious", "prone"].includes(nameOf(mark)),
  );
  return {
    vital,
    isProne: has("prone"),
    icons: shown.slice(0, MAX_ICONS),
    others: Math.max(0, shown.length - MAX_ICONS),
  };
}

type ViewedCreature = Extract<PlayersView, { stage: "table" }>["creatures"][number];

/** All that the players know of the state of a creature, and nothing else. */
export const marksOfView = (creature: ViewedCreature): Mark[] => [
  ...creature.markers,
  ...(creature.kind === "monster" && creature.wounded ? [{ type: "wounded" } as const] : []),
];

/** What is drawn on a token. */
export interface TokenMarks extends Pick<Condition, "vital" | "isProne" | "others"> {
  readonly icons: readonly TokenIcon[];
}
export interface TokenIcon {
  readonly mark: Mark;
  /** The players do not see it. Only for the GM. */
  readonly isPrivate: boolean;
}

/** Null if there is nothing to draw. */
export function tokenMarksOf(
  marks: readonly (Mark & { visibility?: string })[],
): TokenMarks | null {
  if (marks.length === 0) return null;
  const { icons, ...others } = summarize(marks);
  return {
    ...others,
    icons: icons.map((mark) => ({ mark, isPrivate: mark.visibility === "gm_only" })),
  };
}
