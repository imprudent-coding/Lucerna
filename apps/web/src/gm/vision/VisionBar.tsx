import type { VisionMode } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import { IconButton } from "../../components/buttons.tsx";
import { MenuButton } from "../../components/menu.tsx";
import { useNotify } from "../../components/notifications.tsx";
import { useGm } from "../gm-context.ts";
import { useShortcuts } from "../shortcuts.ts";
import { MODES } from "./modes.tsx";
import "./vision.css";

/** In the top bar: how much the players see now, and how to change it. */
export function VisionBar() {
  const { t } = useTranslation();
  const notify = useNotify();
  const { state, send, vision, isPlayPaused } = useGm();
  const { visionMode } = state.session;
  const nameOf = (mode: VisionMode) => t(`gm.vision.modes.${mode}.name`);
  const set = async (mode: VisionMode) =>
    mode === visionMode || (await send({ type: "set_vision_mode", visionMode: mode })).ok;
  /** Frozen is left in the same way as it was entered. */
  const press = (mode: VisionMode) =>
    set(mode === "frozen" && vision.isFrozen ? vision.lastMode : mode);
  useShortcuts(
    (isPlayPaused ? [] : MODES).map(({ id, key }) => ({
      keys: [key],
      name: t("gm.vision.modeKey", { name: nameOf(id) }),
      run: async (event) => {
        if (event.repeat) return;
        const wanted = id === "frozen" && vision.isFrozen ? vision.lastMode : id;
        // The bar is far from the map, and a screen reader does not read it.
        if (await set(wanted)) notify.info(t("gm.vision.now", { name: nameOf(wanted) }), "vision");
      },
    })),
  );
  const name = nameOf(visionMode);
  const current = MODES.find(({ id }) => id === visionMode);
  return (
    <div
      role="group"
      className="vision-bar"
      aria-label={t("gm.vision.label")}
      data-frozen={vision.isFrozen}
    >
      <MenuButton
        label={t("gm.vision.choose", { name })}
        items={MODES.map(({ id, icon }) => ({
          // The first line is the name.
          label: `${nameOf(id)}\n${t(`gm.vision.modes.${id}.help`)}`,
          icon,
          isChecked: id === visionMode,
          onSelect: () => void set(id),
        }))}
      >
        {current?.icon}
        <strong>{name}</strong>
        <span aria-hidden="true">▾</span>
      </MenuButton>
      {MODES.filter(({ isQuick }) => isQuick).map(({ id, key, icon }) => (
        <IconButton
          key={id}
          label={id === "frozen" && vision.isFrozen ? t("gm.vision.unfreeze") : nameOf(id)}
          shortcut={key}
          icon={icon}
          tooltipSide="bottom-left"
          aria-pressed={id === visionMode}
          onClick={() => void press(id)}
        />
      ))}
    </div>
  );
}
