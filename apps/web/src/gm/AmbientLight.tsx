import type { AmbientLight, Scene } from "@lucerna/schema";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/buttons.tsx";
import { Icon } from "../components/icons.tsx";
import { MenuButton } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { useGm } from "./gm-context.ts";
import { useShortcuts } from "./shortcuts.ts";

const AMBIENT_LIGHTS: readonly AmbientLight[] = ["day", "twilight", "night"];
const KEY = "K";
const ICONS: Record<AmbientLight, ReactNode> = {
  day: <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />, // prettier-ignore
  twilight: <path d="M3 17.5h18M7 21h10M7.5 17.5a4.5 4.5 0 0 1 9 0M12 6.5v3M4.5 10l1.8 1.8M19.5 10l-1.8 1.8" />, // prettier-ignore
  night: <path d="M19.5 14.5A8 8 0 1 1 9.5 4.5a6.5 6.5 0 0 0 10 10z" />,
};

/** An edit like the others: shown at once, and taken back with the undo of the editor. */
function useAmbientLight(scene: Scene) {
  const { editing } = useGm();
  return (ambientLight: AmbientLight) =>
    editing.commit(scene, { ...scene, ambientLight }) === "sent";
}

/** In the top bar, in play and while editing. */
export function AmbientLightMenu({ scene }: { scene: Scene }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const set = useAmbientLight(scene);
  const { ambientLight } = scene;
  const next = () => {
    const index = AMBIENT_LIGHTS.indexOf(ambientLight);
    const value = AMBIENT_LIGHTS[(index + 1) % AMBIENT_LIGHTS.length] ?? "day";
    // The button is far from the map, and a screen reader does not read it.
    if (set(value)) notify.info(t("gm.ambientLight.now", { name: t(`gm.ambientLight.${value}`) }), "ambient-light"); // prettier-ignore
  };
  useShortcuts([{ keys: [KEY], name: t("gm.ambientLight.next"), run: next }]);
  const name = t(`gm.ambientLight.${ambientLight}`);
  return (
    <div className="ambient-light" title={t("gm.ambientLight.choose", { name })}>
      <MenuButton
        label={t("gm.ambientLight.choose", { name })}
        items={AMBIENT_LIGHTS.map((value) => ({
          label: t(`gm.ambientLight.${value}`),
          icon: <Icon>{ICONS[value]}</Icon>,
          isChecked: value === ambientLight,
          onSelect: () => set(value),
        }))}
      >
        <Icon>{ICONS[ambientLight]}</Icon>
        <span>{name}</span>
        <span aria-hidden="true">▾</span>
      </MenuButton>
    </div>
  );
}

/** In the panel of the tools that depend on it. */
export function AmbientLightButtons({
  scene,
  onChosen,
}: {
  scene: Scene;
  onChosen: (text: string) => void;
}) {
  const { t } = useTranslation();
  const set = useAmbientLight(scene);
  return (
    <div className="editor-group" role="group" aria-label={t("gm.ambientLight.label")}>
      <h3>{t("gm.ambientLight.label")}</h3>
      <div className="editor-types">
        {AMBIENT_LIGHTS.map((value) => (
          <Button
            key={value}
            aria-pressed={value === scene.ambientLight}
            aria-keyshortcuts={KEY}
            onClick={() => {
              if (!set(value)) return;
              onChosen(t("gm.ambientLight.now", { name: t(`gm.ambientLight.${value}`) }));
            }}
          >
            {t(`gm.ambientLight.${value}`)}
          </Button>
        ))}
      </div>
    </div>
  );
}
