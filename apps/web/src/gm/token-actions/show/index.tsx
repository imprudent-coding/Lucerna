import type { TokenAction } from "../../extensions.ts";
import { setHidden } from "../../set-hidden.ts";

export default {
  id: "show",
  order: 15,
  name: (t) => t("gm.tokens.showSelected"),
  keys: ["U"],
  // For one token, the menu already has it.
  choices: () => [],
  run: (gm, token) => setHidden(gm, [token], false),
  group: {
    choices: (gm, tokens, t) => {
      const hidden = tokens.filter(({ isHidden }) => isHidden).length;
      return hidden > 0
        ? [{ label: t("gm.tokens.showCount", { count: hidden }), run: () => setHidden(gm, tokens, false) }] // prettier-ignore
        : [];
    },
    run: (gm, tokens) => setHidden(gm, tokens, false),
  },
} satisfies TokenAction;
