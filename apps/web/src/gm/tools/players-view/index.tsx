import type { GmTool } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { Icon } from "../../../components/icons.tsx";
import { WATCH_KEY } from "../../vision/VisionNotes.tsx";

/** A screen with an eye, filled while the GM looks at it. */
function PlayersViewIcon() {
  const { isWatching } = useGm().vision;
  return (
    <Icon>
      <path d="M3 4h18v13H3zM8.5 20.5h7" fill={isWatching ? "#15120f" : "none"} />
      <path d="M6.5 10.5S8.5 7 12 7s5.5 3.5 5.5 3.5S15.5 14 12 14s-5.5-3.5-5.5-3.5z" />
      <circle cx="12" cy="10.5" r="1.4" fill={isWatching ? "currentColor" : "none"} />
    </Icon>
  );
}

/** Only for this window: nothing changes for the players. */
export default {
  id: "players-view",
  kind: "action",
  order: 105,
  name: (t) => t("gm.vision.watch"),
  keys: [WATCH_KEY],
  icon: <PlayersViewIcon />,
  run: ({ vision, setMode }) => {
    if (!vision.isWatching) setMode("select");
    vision.watch(!vision.isWatching);
  },
} satisfies GmTool;
