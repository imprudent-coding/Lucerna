import { useTranslation } from "react-i18next";
import type { Shortcut } from "./shortcuts.ts";

const ARROWS: Partial<Record<string, string>> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};

export function ShortcutList({ shortcuts }: { shortcuts: readonly Shortcut[] }) {
  const { t } = useTranslation();
  const named: Partial<Record<string, string>> = {
    ...ARROWS,
    Escape: t("gm.keys.escapeKey"),
    Delete: t("gm.keys.deleteKey"),
    Enter: t("gm.keys.enterKey"),
    Backspace: t("gm.keys.backspaceKey"),
    PageUp: t("gm.keys.pageUpKey"),
    PageDown: t("gm.keys.pageDownKey"),
    "Ctrl+Shift+Z": t("gm.editor.shortcuts.redo"),
  };
  return (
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
  );
}
