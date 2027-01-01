import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";

/** What the map does by itself: select and drag the tokens, or drag the map. */
export default {
  id: "select",
  kind: "mode",
  movesTokens: true,
  order: 10,
  name: (t) => t("gm.tools.select"),
  keys: ["V"],
  icon: (
    <Icon>
      <path d="M6 3.5l12.5 8-5.6 1.3 3.2 6-2.6 1.4-3.2-6L6 18z" />
    </Icon>
  ),
} satisfies GmTool;
