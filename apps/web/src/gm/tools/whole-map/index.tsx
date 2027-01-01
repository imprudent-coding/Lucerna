import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";

export default {
  id: "whole-map",
  kind: "action",
  order: 130,
  name: (t) => t("gm.tools.wholeMap"),
  keys: ["0"],
  icon: (
    <Icon>
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </Icon>
  ),
  run: ({ view }) => view?.fit({ animate: true }),
} satisfies GmTool;
