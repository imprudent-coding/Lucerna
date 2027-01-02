import { useTranslation } from "react-i18next";
import type { GmPanel } from "../../extensions.ts";
import { useActiveShortcuts } from "../../shortcuts.ts";

const ARROWS: Partial<Record<string, string>> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};

function ShortcutsPanel() {
  const { t } = useTranslation();
  const named: Partial<Record<string, string>> = {
    ...ARROWS,
    Escape: t("gm.keys.escapeKey"),
    Delete: t("gm.keys.deleteKey"),
  };
  const shortcuts = useActiveShortcuts();
  return (
    <>
      <p className="gm-panel-help">{t("gm.keys.help")}</p>
      <dl className="gm-keys">
        {shortcuts.map(({ keys: [key = ""], name }) => (
          <div key={key}>
            <dt>
              <kbd>{named[key] ?? key}</kbd>
            </dt>
            <dd>{name}</dd>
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
