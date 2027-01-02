import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";
import { tokenIdsInside } from "../../selection.ts";

/** Hidden tokens too: these are the ones that the GM sees on the map now. */
export default {
  id: "select-in-view",
  kind: "action",
  selects: true,
  order: 140,
  name: (t) => t("gm.tools.selectInView"),
  keys: ["L"],
  icon: (
    <Icon>
      <path d="M4 4h16v16H4z" strokeDasharray="3 2.3" />
      <path d="M11 9a2.2 2.2 0 1 1-4.4 0A2.2 2.2 0 0 1 11 9zM17.4 15a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z" />
    </Icon>
  ),
  run: ({ view, tokens, select }) => {
    if (view) select(tokenIdsInside(tokens, view.visibleRect));
  },
} satisfies GmTool;
