import { Icon } from "../../../components/icons.tsx";
import { Editor } from "../../editor/Editor.tsx";
import type { GmTool } from "../../extensions.ts";

/** What is drawn on the scene: for now walls, doors and windows. Its own tools are in `gm/editor/tools`. */
export default {
  id: "edit",
  kind: "mode",
  order: 30,
  name: (t) => t("gm.editor.title"),
  keys: ["D"],
  icon: (
    <Icon>
      <path d="M4 6h16v12H4zM4 12h7M15 12h5M11 6v3M11 18v-3" />
    </Icon>
  ),
  Active: Editor,
  usesArrows: true,
  takesFocus: true,
  hasPanel: true,
  pausesPlay: true,
  mapHelp: (t) => t("gm.editor.mapHelp"),
} satisfies GmTool;
