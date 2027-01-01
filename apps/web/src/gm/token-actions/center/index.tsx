import type { TokenAction } from "../../extensions.ts";

export default {
  id: "center",
  order: 1000,
  name: (t) => t("gm.tokens.center"),
  isMain: true,
  run: ({ view }, token) => view?.centerOn(token.position, { animate: true }),
} satisfies TokenAction;
