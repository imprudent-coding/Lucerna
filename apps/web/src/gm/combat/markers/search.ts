import { conditionSchema, MAX_EXHAUSTION, MAX_ROUNDS, type StatusMarker, type TableState } from "@lucerna/schema"; // prettier-ignore
import type { TFunction } from "i18next";
import type { CommandInput } from "../../../backend/backend.ts";
import { markName } from "../../../markers/names.ts";

type WithMarker<Type> = Extract<CommandInput, { type: Type }> extends { marker: infer Marker } ? Marker : never; // prettier-ignore
export type NewMarker = WithMarker<"add_marker">;
export type MarkerRef = WithMarker<"remove_marker">;
type WithoutOptions<Any> = Any extends unknown ? Omit<Any, "visibility" | "roundsLeft" | "turnOf" | "countsAt"> : never; // prettier-ignore
/** What the GM chooses first: its visibility and its duration are apart. */
export type MarkerChoice = WithoutOptions<NewMarker>;

/** As they are in the palette: the conditions, then what happens at 0 hit points. */
const RULE_CHOICES: readonly MarkerChoice[] = [
  ...conditionSchema.options.map((condition) => ({ type: "condition" as const, condition })),
  { type: "exhaustion", level: 1 },
  { type: "concentration" },
  { type: "down", deathSaves: { successes: 0, failures: 0 } },
  { type: "stable" },
  { type: "dead" },
];

/** With the custom ones that some creature has, to give them to others. */
export function listChoices({ creatures }: Pick<TableState, "creatures">): MarkerChoice[] {
  const custom = new Map(
    creatures.flatMap(({ markers }) =>
      markers.flatMap((marker) => {
        if (marker.type !== "custom") return [];
        const { type, id, name, color } = marker;
        return [[id, { type, id, name, color }] as const];
      }),
    ),
  );
  return [...RULE_CHOICES, ...custom.values()];
}

/** What tells it from the others of a creature. */
export function refOf(marker: MarkerChoice | StatusMarker): MarkerRef | undefined {
  switch (marker.type) {
    case "condition":
      return { type: marker.type, condition: marker.condition };
    case "custom":
      return marker.id === undefined ? undefined : { type: marker.type, id: marker.id };
    default:
      return { type: marker.type };
  }
}

export const keyOf = (marker: MarkerChoice | StatusMarker): string =>
  marker.type === "condition" ? marker.condition : marker.type === "custom" ? `custom ${marker.id}` : marker.type; // prettier-ignore

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();

/**
 * The markers that start with what was typed, in the language of the page. Those with another word that starts so come
 * after. A number at the end is the duration in rounds, or the level of exhaustion.
 */
export function searchMarkers(
  t: TFunction,
  choices: readonly MarkerChoice[],
  text: string,
): { found: MarkerChoice[]; name: string; number: number | null } {
  const [, name = "", digits] = /^(.*?)(?:\s*(\d{1,6}))?$/.exec(text.trim()) ?? [];
  const wanted = plain(name.trim());
  const rank = (choice: MarkerChoice) => {
    const own = plain(choice.type === "exhaustion" ? t("markers.exhaustion") : markName(t, choice));
    if (own.startsWith(wanted)) return 0;
    return own.split(/\s+/).some((word) => word.startsWith(wanted)) ? 1 : 2;
  };
  const found = choices.filter((choice) => rank(choice) < 2).toSorted((a, b) => rank(a) - rank(b));
  const number = digits === undefined ? null : Math.min(Number(digits), MAX_ROUNDS);
  return {
    found: found.map((choice) =>
      choice.type === "exhaustion" && number !== null
        ? { ...choice, level: Math.min(Math.max(number, 1), MAX_EXHAUSTION) }
        : choice,
    ),
    name: name.trim(),
    number: number === 0 ? null : number,
  };
}
