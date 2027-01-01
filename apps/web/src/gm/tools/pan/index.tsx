import { useEffect } from "react";
import { Icon } from "../../../components/icons.tsx";
import type { GmTool } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";

/** The pointer moves the map, even from a token. */
function HoldPan() {
  const { view } = useGm();
  useEffect(() => {
    view?.holdPan(true);
    return () => view?.holdPan(false);
  }, [view]);
  return null;
}

export default {
  id: "pan",
  kind: "mode",
  order: 20,
  name: (t) => t("gm.tools.pan"),
  keys: ["M"],
  icon: (
    <Icon>
      <path d="M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5" />
    </Icon>
  ),
  Active: HoldPan,
} satisfies GmTool;
