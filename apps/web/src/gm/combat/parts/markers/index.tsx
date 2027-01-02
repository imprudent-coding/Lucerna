import type { Creature } from "@lucerna/schema";
import type { CombatPart } from "../../../extensions.ts";
import { useGm } from "../../../gm-context.ts";
import { useCombat } from "../../combat-context.ts";
import { MarkerChips } from "../../markers/MarkerChip.tsx";
import { MarkerPalette } from "../../markers/MarkerPalette.tsx";
import "../../markers/markers.css";

const Row = ({ creature }: { creature: Creature }) => <MarkerChips creature={creature} />;

/** For those selected together, also outside the combat. */
function Selected() {
  const { state, creatures } = useGm();
  const { hasPanel } = useCombat();
  const chosen = state.creatures.filter(({ id }) => creatures.selectedIds.includes(id));
  const [first] = chosen;
  if (!first) return null;
  const hasRow = hasPanel && state.session.initiative.some(({ creatureId }) => creatureId === first.id); // prettier-ignore
  return (
    <>
      {chosen.length === 1 && !hasRow && <MarkerChips creature={first} />}
      <MarkerPalette creatures={chosen} />
    </>
  );
}

export default { id: "markers", order: 20, Row, Selected } satisfies CombatPart;
