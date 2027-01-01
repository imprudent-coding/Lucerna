import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { ServerStatus } from "./ServerStatus.tsx";

/** The name is not translated. */
const APP_NAME = "Lucerna";
const SOURCE_CODE_URL = "https://github.com/imprudent-coding/lucerna";

export function App() {
  const { t } = useTranslation();
  return (
    <>
      <header>
        <LanguageSwitch />
      </header>
      <main>
        <h1>{APP_NAME}</h1>
        <p>{t("app.tagline")}</p>
        <ServerStatus />
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </>
  );
}
