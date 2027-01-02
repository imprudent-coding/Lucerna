import { useEffect, useState } from "react";
import { I18nextProvider, useTranslation } from "react-i18next";
import type { TableSnapshot } from "../../backend/backend.ts";
import { Shown } from "../../players/PlayersPage.tsx";
import { useGm } from "../gm-context.ts";
import { useShortcuts } from "../shortcuts.ts";

/** Over the map of the GM: the component of the players' screen, with the same view. */
export function PlayersPreview({
  connection,
}: {
  connection: TableSnapshot<unknown>["connection"];
}) {
  const { t, i18n } = useTranslation();
  const { imageSource, state, vision } = useGm();
  const { view, watch } = vision;
  const language = state.session.playersScreenLanguage;
  // That screen has its own language.
  const [translations] = useState(() => i18n.cloneInstance({ lng: language }));
  useEffect(() => void translations.changeLanguage(language), [translations, language]);
  useShortcuts([{ keys: ["Escape"], name: t("gm.vision.backToMap"), run: () => watch(false) }]);
  return (
    <section className="players vision-preview" aria-label={t("gm.vision.watch")} lang={language}>
      {view ? (
        <I18nextProvider i18n={translations}>
          <Shown view={view} connection={connection} findImage={imageSource} />
        </I18nextProvider>
      ) : (
        <p className="vision-unknown">{t("gm.vision.unknown")}</p>
      )}
    </section>
  );
}
