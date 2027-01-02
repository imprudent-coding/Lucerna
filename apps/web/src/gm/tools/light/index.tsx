import { Icon } from "../../../components/icons.tsx";
import { toggleLight, useIsLightShown } from "../../../map/light-switch.ts";
import type { GmTool } from "../../extensions.ts";

/** A lamp, crossed out while the light is hidden. */
function LampIcon() {
  const isShown = useIsLightShown();
  return (
    <Icon>
      <path d="M9 17h6M10 20.5h4M9.5 17c0-2.5-3-3.8-3-7.3a5.5 5.5 0 0 1 11 0c0 3.5-3 4.8-3 7.3" />
      {!isShown && <path d="M4 3.5l16 17" />}
    </Icon>
  );
}

/** Only for this window: the players' screen does not change. */
export default {
  id: "light",
  kind: "action",
  order: 150,
  name: (t) => t("gm.tools.light"),
  keys: ["I"],
  icon: <LampIcon />,
  run: toggleLight,
} satisfies GmTool;
