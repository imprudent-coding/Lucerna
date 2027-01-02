import type { Creature, StatusMarker, TableState } from "@lucerna/schema";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { MarkerIcon } from "../../../markers/MarkerIcon.tsx";
import { markName, reminderOf } from "../../../markers/names.ts";
import { bySeriousness } from "../../../markers/seriousness.ts";
import { useGm } from "../../gm-context.ts";
import { useCombat } from "../combat-context.ts";
import { nameOf } from "../describe.ts";
import { describeHealth } from "../health.ts";
import { keyOf, refOf } from "./search.ts";
import { useTip } from "./Tip.tsx";

/** How long it still lasts. Null if it stays until it is removed. */
function describeDuration(
  t: TFunction,
  state: TableState,
  creature: Creature,
  { roundsLeft, turnOf, countsAt }: StatusMarker,
): string | null {
  if (roundsLeft === undefined) return null;
  const name = nameOf(state, turnOf ?? creature.id);
  const lasting = t("gm.combat.markers.left", { count: roundsLeft });
  if (name === undefined) return lasting;
  return `${lasting} ${t(`gm.combat.markers.counts.${countsAt ?? "end"}`, { name })}`;
}

/** The markers of a creature. A click takes one away. */
export function MarkerChips({ creature }: { creature: Creature }) {
  const { t } = useTranslation();
  if (creature.markers.length === 0) return null;
  return (
    <ul className="marker-chips" aria-label={t("gm.combat.markers.of", { name: creature.name })}>
      {bySeriousness(creature.markers).map((marker) => (
        <li key={keyOf(marker)}>
          <MarkerChip creature={creature} marker={marker} />
        </li>
      ))}
    </ul>
  );
}

function MarkerChip({ creature, marker }: { creature: Creature; marker: StatusMarker }) {
  const { t } = useTranslation();
  const { state } = useGm();
  const { change, isBusy } = useCombat();
  const isPrivate = marker.visibility === "gm_only";
  const name = markName(t, marker);
  const facts = [
    reminderOf(t, marker),
    describeDuration(t, state, creature, marker),
    isPrivate ? t("gm.combat.markers.isPrivate") : null,
  ].filter((fact) => fact !== null);
  const { props, tip } = useTip(
    <>
      <strong>{name}</strong>
      {facts.map((fact) => (
        <span key={fact}>{fact}</span>
      ))}
      <em>{t("gm.combat.markers.clickToRemove")}</em>
    </>,
  );
  const remove = () => {
    const ref = refOf(marker);
    if (isBusy || !ref) return;
    void change(
      { type: "remove_marker", creatureIds: [creature.id], marker: ref },
      (before, after) =>
        describeHealth(t, before, after) ||
        t("gm.combat.markers.removed", { marker: name, name: creature.name }),
    );
  };
  return (
    <>
      <button
        type="button"
        className="marker-chip"
        aria-label={t("gm.combat.markers.remove", { marker: name, name: creature.name })}
        aria-description={facts.join(" ")}
        onClick={remove}
        {...props}
      >
        <MarkerIcon mark={marker} isPrivate={isPrivate} />
        {marker.roundsLeft !== undefined && <span aria-hidden="true">{marker.roundsLeft}</span>}
      </button>
      {tip}
    </>
  );
}
