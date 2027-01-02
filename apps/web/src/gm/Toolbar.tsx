import { useTranslation } from "react-i18next";
import { IconButton } from "../components/buttons.tsx";
import { TOOLS } from "./extensions.ts";
import { useGm } from "./gm-context.ts";

/** First what the pointer does, then the actions. */
export function Toolbar() {
  const { t } = useTranslation();
  const gm = useGm();
  return (
    <div role="group" className="gm-tools" aria-label={t("gm.tools.label")}>
      <div role="group" aria-label={t("gm.tools.modes")}>
        {TOOLS.map(
          (tool) =>
            tool.kind === "mode" && (
              <IconButton
                key={tool.id}
                label={tool.name(t)}
                shortcut={tool.keys?.[0]}
                icon={tool.icon}
                aria-pressed={tool.id === gm.modeId}
                onClick={() => gm.setMode(tool.id)}
              />
            ),
        )}
      </div>
      <div role="group" aria-label={t("gm.tools.actions")}>
        {TOOLS.map(
          (tool) =>
            tool.kind === "action" && (
              <IconButton
                key={tool.id}
                label={tool.name(t)}
                shortcut={tool.keys?.[0]}
                icon={tool.icon}
                disabled={tool.selects && !gm.canSelect}
                onClick={() => tool.run(gm)}
              />
            ),
        )}
      </div>
    </div>
  );
}
