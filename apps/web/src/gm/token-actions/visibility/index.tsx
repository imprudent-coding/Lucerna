import type { SceneToken } from "../../../map/map-model.ts";
import type { TokenAction } from "../../extensions.ts";
import type { Gm } from "../../gm-context.ts";

const change = ({ send }: Gm, { id, isHidden }: SceneToken) =>
  void send({ type: "set_token_hidden", tokenId: id, hidden: !isHidden });

export default {
  id: "visibility",
  order: 10,
  name: (t) => t("gm.tokens.changeVisibility"),
  keys: ["H"],
  choices: (gm, token, t) => [
    {
      label: t(token.isHidden ? "gm.tokens.show" : "gm.tokens.hide"),
      run: () => change(gm, token),
    },
  ],
  run: change,
} satisfies TokenAction;
