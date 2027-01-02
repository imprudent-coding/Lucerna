import type { TableState } from "@lucerna/schema";
import type { SceneToken } from "../../../map/map-model.ts";
import type { TokenAction } from "../../extensions.ts";

const absentFrom = ({ session }: TableState, tokens: readonly SceneToken[]) =>
  tokens
    .map(({ creature }) => creature.id)
    .filter((id) => !session.initiative.some(({ creatureId }) => creatureId === id));

/** Without a result, which the panel asks. Who is already there is left alone. */
const addAll: NonNullable<TokenAction["group"]>["run"] = ({ state, send }, tokens) => {
  const combatants = absentFrom(state, tokens).map((creatureId) => ({ creatureId, result: null }));
  if (combatants.length > 0) void send({ type: "add_combatants", combatants });
};

export default {
  id: "initiative",
  order: 25,
  name: (t) => t("gm.combat.addToken"),
  choices: (gm, token, t) =>
    absentFrom(gm.state, [token]).length > 0
      ? [{ label: t("gm.combat.addToken"), run: () => addAll(gm, [token]) }]
      : [],
  run: (gm, token) => addAll(gm, [token]),
  group: {
    choices: (gm, tokens, t) => {
      const count = absentFrom(gm.state, tokens).length;
      return count > 0
        ? [{ label: t("gm.combat.addTokens", { count }), run: () => addAll(gm, tokens) }]
        : [];
    },
    run: addAll,
  },
} satisfies TokenAction;
