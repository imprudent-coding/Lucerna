import type { TokenAction } from "../../extensions.ts";

export default {
  id: "remove",
  order: 2000,
  name: (t) => t("gm.tokens.remove"),
  keys: ["Delete", "Backspace"],
  isDangerous: true,
  run: (gm, token) => void gm.removeTokens([token]),
  group: {
    choices: (gm, tokens, t) => [
      {
        label: t("gm.tokens.removeCount", { count: tokens.length }),
        isDangerous: true,
        run: () => void gm.removeTokens(tokens),
      },
    ],
    run: (gm, tokens) => void gm.removeTokens(tokens),
  },
} satisfies TokenAction;
