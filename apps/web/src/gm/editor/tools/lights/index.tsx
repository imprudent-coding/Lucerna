import type { Scene } from "@lucerna/schema";
import { useState } from "react";
import { Icon } from "../../../../components/icons.tsx";
import { LIGHT_PRESETS, type LightLook } from "../../lights.ts";
import { Selection } from "../../Selection.tsx";
import type { EditorTool } from "../../tools.ts";

/** The selection tool for the lights only, where a click on an empty place puts another one. */
function Lights({ scene }: { scene: Scene }) {
  const [look, setLook] = useState<LightLook>(LIGHT_PRESETS.torch);
  return <Selection scene={scene} placing={{ look, setLook }} />;
}

export default {
  id: "lights",
  order: 50,
  name: (t) => t("gm.editor.lights.name"),
  key: "5",
  icon: (
    <Icon>
      <path d="M12 3c3 3.5 4.5 5.6 4.5 8a4.5 4.5 0 0 1-9 0c0-1.4.7-2.6 1.7-3.7.3 1.4 1 2.1 1.8 2.4C11 7.5 11 5.2 12 3zM10 18.5h4M10.5 21.5h3" />
    </Icon>
  ),
  Active: Lights,
} satisfies EditorTool;
