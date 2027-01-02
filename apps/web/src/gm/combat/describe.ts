import type { StatusMarker, StepSummary, TableState } from "@lucerna/schema";
import type { TFunction } from "i18next";

/** More than these are counted, not named. */
const MAX_NAMES = 2;

export const nameOf = ({ creatures }: Pick<TableState, "creatures">, id: string) =>
  creatures.find((creature) => creature.id === id)?.name;

/** What `undo` would take back, for the button. */
export function describeStep(t: TFunction, state: TableState, step: StepSummary): string {
  const { command, creatureIds } = step;
  const names = creatureIds.flatMap((id) => nameOf(state, id) ?? []);
  const who =
    names.length === creatureIds.length && names.length <= MAX_NAMES
      ? t("gm.combat.names", { names })
      : t("gm.combat.creatures", { count: creatureIds.length });
  return t(`gm.combat.steps.${command}`, { who });
}

export function describeMarker(t: TFunction, marker: StatusMarker): string {
  switch (marker.type) {
    case "condition":
      return t(`markers.${marker.condition}`);
    case "custom":
      return marker.name;
    default:
      return t(`markers.${marker.type}`);
  }
}
