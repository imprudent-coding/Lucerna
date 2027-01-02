import { languageSchema, type Language } from "@lucerna/schema";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { Select } from "../../../components/fields.tsx";
import type { GmPanel } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";
import { PlayersLink } from "../../players-screen/PlayersLink.tsx";
import { useFraming } from "../../players-screen/use-framing.ts";

/** All that is about the players' screen. */
function PlayersPanel() {
  const { t } = useTranslation();
  return (
    <div className="players-panel">
      <section>
        <h2>{t("gm.players.view")}</h2>
        <View />
      </section>
      <PlayersLink />
      <section>
        <h2>{t("gm.players.language")}</h2>
        <ScreenLanguage />
      </section>
    </div>
  );
}

function View() {
  const { t } = useTranslation();
  const { state, scene, showScene, openScene, setMode, vision } = useGm();
  const { area, isHere, frameView, showWholeMap } = useFraming();
  const shown = state.scene;
  if (!shown) {
    return (
      <>
        <p className="scenes-shown">{t("gm.scenes.playersSeeNothing")}</p>
        {scene ? (
          <Button onClick={() => showScene(scene.id)}>
            {t("gm.players.showNamed", { name: scene.name })}
          </Button>
        ) : (
          <p className="gm-panel-help">{t("gm.players.noScene")}</p>
        )}
      </>
    );
  }
  return (
    <>
      <p className="scenes-shown">
        {vision.isFrozen
          ? t(area ? "gm.vision.frozenArea" : "gm.vision.frozenWhole", { name: shown.name })
          : t(area ? "gm.players.seeAreaOf" : "gm.players.seeWhole", { name: shown.name })}
      </p>
      <div className="actions">
        {isHere ? (
          <>
            <Button onClick={() => setMode("framing")}>{t("gm.players.drawArea")}</Button>
            <Button onClick={frameView}>{t("gm.players.frameView")}</Button>
          </>
        ) : (
          <Button onClick={() => openScene(shown.id)}>
            {t("gm.players.goTo", { name: shown.name })}
          </Button>
        )}
        {area && <Button onClick={showWholeMap}>{t("gm.players.showWholeMap")}</Button>}
      </div>
      <p className="gm-panel-help">
        {t(isHere ? "gm.players.viewHelp" : "gm.players.viewElsewhere")}
      </p>
    </>
  );
}

function ScreenLanguage() {
  const { t } = useTranslation();
  const { state, send } = useGm();
  const [chosen, setChosen] = useState<Language | null>(null);
  const change = async (language: Language) => {
    setChosen(language);
    await send({ type: "set_players_screen_language", language });
    setChosen(null);
  };
  return (
    <Select
      label={t("gm.players.languageLabel")}
      value={chosen ?? state.session.playersScreenLanguage}
      options={languageSchema.options.map((language) => ({
        value: language,
        label: t("language.name", { lng: language }),
      }))}
      isBusy={chosen !== null}
      onChange={(language) => void change(language)}
    />
  );
}

export default {
  id: "players",
  order: 30,
  name: (t) => t("gm.players.title"),
  Content: PlayersPanel,
} satisfies GmPanel;
