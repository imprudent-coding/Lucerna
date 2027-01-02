import type { TokenAction } from "../../extensions.ts";

export default {
  id: "center",
  order: 1000,
  name: (t) => t("gm.tokens.center"),
  isMain: true,
  run: ({ view }, token) => view?.centerOn(token.position, { animate: true }),
  group: {
    choices: () => [],
    run: ({ view }, tokens) => {
      const middle = (axis: 0 | 1) =>
        tokens.reduce((sum, { position }) => sum + position[axis], 0) / tokens.length;
      view?.centerOn([middle(0), middle(1)], { animate: true });
    },
  },
} satisfies TokenAction;
