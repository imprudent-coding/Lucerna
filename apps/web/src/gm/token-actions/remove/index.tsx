import type { TokenAction } from "../../extensions.ts";

export default {
  id: "remove",
  order: 2000,
  name: (t) => t("gm.tokens.remove"),
  keys: ["Delete", "Backspace"],
  isDangerous: true,
  run: (gm, token) => void gm.removeToken(token),
} satisfies TokenAction;
