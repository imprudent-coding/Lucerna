import { CombatPanel } from "../../combat/CombatPanel.tsx";
import type { GmPanel } from "../../extensions.ts";

export default {
  id: "combat",
  order: 15,
  name: (t) => t("gm.combat.title"),
  Content: CombatPanel,
} satisfies GmPanel;
