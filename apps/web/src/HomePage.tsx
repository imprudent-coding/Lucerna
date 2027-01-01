import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { APP_NAME, DEMO_URL, SOURCE_CODE_URL } from "./links.ts";
import { ServerStatus } from "./ServerStatus.tsx";

/** The only page while the server has no accounts. It goes away with its backend. */
export function HomePage() {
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
        <a href={DEMO_URL}>{t("app.demo")}</a>
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </>
  );
}
