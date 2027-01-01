import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";

export default {
  id: "zoom-out",
  kind: "action",
  order: 120,
  name: (t) => t("gm.tools.zoomOut"),
  keys: ["-"],
  icon: (
    <Icon>
      <path d="M16 10.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0zM14.5 14.5L20 20M8 10.5h5" />
    </Icon>
  ),
  run: ({ view }) => view?.zoomOut({ animate: true }),
} satisfies GmTool;
