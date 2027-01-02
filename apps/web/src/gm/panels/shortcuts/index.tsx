import { useTranslation } from "react-i18next";
import type { GmPanel } from "../../extensions.ts";
import { ShortcutList } from "../../ShortcutList.tsx";
import { useActiveShortcuts } from "../../shortcuts.ts";

/** They are not keys alone, so they are not among the shortcuts that register themselves. */
const WITH_POINTER = [
  "space",
  "shiftClick",
  "shiftDrag",
  "shiftDrop",
  "rightClick",
  "wheel",
] as const;

function ShortcutsPanel() {
  const { t } = useTranslation();
  const shortcuts = useActiveShortcuts();
  return (
    <>
      <p className="gm-panel-help">{t("gm.keys.help")}</p>
      <ShortcutList shortcuts={shortcuts} />
      <h2 className="gm-keys-title">{t("gm.keys.pointer")}</h2>
      <dl className="gm-keys gm-keys-pointer">
        {WITH_POINTER.map((gesture) => (
          <div key={gesture}>
            <dt>{t(`gm.keys.gestures.${gesture}`)}</dt>
            <dd>{t(`gm.keys.does.${gesture}`)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export default {
  id: "shortcuts",
  order: 1000,
  name: (t) => t("gm.keys.title"),
  Content: ShortcutsPanel,
} satisfies GmPanel;
