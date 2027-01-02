import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "../LanguageSwitch.tsx";
import { APP_NAME, SOURCE_CODE_URL } from "../links.ts";
import { hrefOf } from "../routes.ts";
import { CAMPAIGN_ID, SAMPLE_PLAYERS_KEY } from "./sync.ts";

export function StartPage() {
  const { t } = useTranslation();
  // The title of the GM screen could still be there.
  useEffect(() => {
    document.title = t("app.title");
  }, [t]);
  return (
    <>
      <header>
        <LanguageSwitch />
      </header>
      <main className="preview-start">
        <h1>{APP_NAME}</h1>
        <p>{t("app.tagline")}</p>
        <p>{t("preview.intro")}</p>
        <div className="actions">
          <a
            className="button button-primary"
            href={hrefOf({ page: "table", campaignId: CAMPAIGN_ID })}
          >
            {t("preview.openGm")}
          </a>
          <a
            className="button button-secondary"
            href={hrefOf({ page: "players", key: SAMPLE_PLAYERS_KEY })}
            target="_blank"
            rel="noopener"
          >
            {t("preview.openPlayers")}
          </a>
        </div>
        <p className="preview-help">{t("preview.openPlayersHelp")}</p>
        <h2>{t("preview.steps.title")}</h2>
        <ol>
          <li>{t("preview.steps.screens")}</li>
          <li>{t("preview.steps.token")}</li>
          <li>{t("preview.steps.door")}</li>
          <li>{t("preview.steps.editor")}</li>
          <li>{t("preview.steps.scene")}</li>
          <li>{t("preview.steps.image")}</li>
        </ol>
        <p className="preview-help">{t("preview.steps.rule")}</p>
        <h2>
          <a href={`${import.meta.env.BASE_URL}demo/`}>{t("app.demo")}</a>
        </h2>
        <p>{t("preview.demoSummary")}</p>
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </>
  );
}
