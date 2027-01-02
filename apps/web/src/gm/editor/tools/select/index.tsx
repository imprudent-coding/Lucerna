import { Icon } from "../../../../components/icons.tsx";
import { Selection } from "../../Selection.tsx";
import type { EditorTool } from "../../tools.ts";

export default {
  id: "select",
  order: 10,
  name: (t) => t("gm.editor.select.name"),
  key: "1",
  icon: (
    <Icon>
      <path d="M6 3.5l12.5 8-5.6 1.3 3.2 6-2.6 1.4-3.2-6L6 18z" />
    </Icon>
  ),
  Active: Selection,
} satisfies EditorTool;
