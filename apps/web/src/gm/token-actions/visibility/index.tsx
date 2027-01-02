import type { SceneToken } from "../../../map/map-model.ts";
import type { TokenAction } from "../../extensions.ts";
import { setHidden } from "../../set-hidden.ts";

const isVisible = ({ isHidden }: SceneToken) => !isHidden;

/** Its key shows only a token that is alone. In a group it would show too much by mistake. */
export default {
  id: "visibility",
  order: 10,
  name: (t) => t("gm.tokens.changeVisibility"),
  keys: ["H"],
  choices: (gm, token, t) => [
    {
      label: t(token.isHidden ? "gm.tokens.show" : "gm.tokens.hide"),
      run: () => setHidden(gm, [token], !token.isHidden),
    },
  ],
  run: (gm, token) => setHidden(gm, [token], !token.isHidden),
  group: {
    choices: (gm, tokens, t) => {
      const visible = tokens.filter(isVisible).length;
      return visible > 0
        ? [{ label: t("gm.tokens.hideCount", { count: visible }), run: () => setHidden(gm, tokens, true) }] // prettier-ignore
        : [];
    },
    run: (gm, tokens) => setHidden(gm, tokens, true),
  },
} satisfies TokenAction;
