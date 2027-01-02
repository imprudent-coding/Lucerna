import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";
import { FogTool } from "../../vision/FogTool.tsx";

/** What the GM covers or reveals on the map, for the players. */
export default {
  id: "fog",
  kind: "mode",
  order: 45,
  name: (t) => t("gm.vision.fog.tool"),
  keys: ["C"],
  icon: (
    <Icon>
      <path d="M7 13.5a3.7 3.7 0 0 1 .3-7.4 5 5 0 0 1 9.5 1.2 3.2 3.2 0 0 1 .2 6.2zM4 17h11M18 17h2M7 20.5h11" />
    </Icon>
  ),
  usesArrows: true,
  takesFocus: true,
  hasPanel: true,
  mapHelp: (t) => t("gm.vision.fog.mapHelp"),
  Active: FogTool,
} satisfies GmTool;
