import { sortScenes } from "@lucerna/table";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { MenuButton } from "../../components/menu.tsx";
import { useGm } from "../gm-context.ts";
import { useShortcuts } from "../shortcuts.ts";
import { ScreenIcon } from "./icons.tsx";

/** In the top bar: the scene that the players see now, and the others to choose from. */
export function PlayersBar() {
  const { t } = useTranslation();
  const { state, scene, showScene, isPlayPaused } = useGm();
  const shown = state.scene;
  const showThis = () => {
    if (scene) showScene(scene.id);
  };
  useShortcuts(
    isPlayPaused ? [] : [{ keys: ["S"], name: t("gm.players.showThisKey"), run: showThis }],
  );
  const name = shown?.name ?? t("gm.players.nothing");
  return (
    <div
      className="players-bar"
      title={t("gm.players.chooseScene", { name })}
      data-shown={shown !== undefined}
    >
      {state.scenes.length > 0 && (
        <MenuButton
          label={t("gm.players.chooseScene", { name })}
          items={sortScenes(state.scenes).map((item) => ({
            label: item.name,
            isChecked: item.id === shown?.id,
            onSelect: () => showScene(item.id),
          }))}
        >
          <ScreenIcon />
          <span className="players-bar-label">{t("gm.players.see")}</span>
          <strong>{name}</strong>
          <span aria-hidden="true">▾</span>
        </MenuButton>
      )}
    </div>
  );
}

/** With the map, as the top bar has little room. Nothing if the players already see the scene. */
export function ShowThisScene() {
  const { t } = useTranslation();
  const { state, scene, showScene } = useGm();
  if (!scene || scene.id === state.scene?.id) return null;
  return (
    <Button kind="primary" aria-keyshortcuts="S" onClick={() => showScene(scene.id)}>
      {t("gm.players.showThis")}
    </Button>
  );
}
