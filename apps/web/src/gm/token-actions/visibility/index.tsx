import type { SceneToken } from "../../../map/map-model.ts";
import type { TokenAction } from "../../extensions.ts";
import type { Gm } from "../../gm-context.ts";

const change = ({ send }: Gm, tokens: readonly SceneToken[], hidden: boolean) => {
  for (const { id, isHidden } of tokens) {
    if (isHidden !== hidden) void send({ type: "set_token_hidden", tokenId: id, hidden });
  }
};

export default {
  id: "visibility",
  order: 10,
  name: (t) => t("gm.tokens.changeVisibility"),
  keys: ["H"],
  choices: (gm, token, t) => [
    {
      label: t(token.isHidden ? "gm.tokens.show" : "gm.tokens.hide"),
      run: () => change(gm, [token], !token.isHidden),
    },
  ],
  run: (gm, token) => change(gm, [token], !token.isHidden),
  group: {
    choices: (gm, tokens, t) => {
      const hidden = tokens.filter(({ isHidden }) => isHidden).length;
      const visible = tokens.length - hidden;
      return [
        ...(hidden > 0
          ? [{ label: t("gm.tokens.showCount", { count: hidden }), run: () => change(gm, tokens, false) }] // prettier-ignore
          : []),
        ...(visible > 0
          ? [{ label: t("gm.tokens.hideCount", { count: visible }), run: () => change(gm, tokens, true) }] // prettier-ignore
          : []),
      ];
    },
    // Hiding comes first: what was shown too early cannot be taken back.
    run: (gm, tokens) =>
      change(
        gm,
        tokens,
        tokens.some(({ isHidden }) => !isHidden),
      ),
  },
} satisfies TokenAction;
