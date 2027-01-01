import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "../LanguageSwitch.tsx";

/** The name is not translated. */
const APP_NAME = "Lucerna";
const SOURCE_CODE_URL = "https://github.com/imprudent-coding/lucerna";

export function StartPage() {
  const { t } = useTranslation();
  const base = import.meta.env.BASE_URL;
  return (
    <>
      <header>
        <LanguageSwitch />
      </header>
      <main>
        <h1>{APP_NAME}</h1>
        <p>{t("app.tagline")}</p>
        <p>{t("preview.intro")}</p>
        <ul className="preview-pages">
          <li>
            <a href={`${base}map/`}>{t("preview.map.title")}</a>
            <p>{t("preview.map.summary")}</p>
          </li>
          <li>
            <a href={`${base}demo/`}>{t("app.demo")}</a>
            <p>{t("preview.demoSummary")}</p>
          </li>
        </ul>
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </>
  );
}
