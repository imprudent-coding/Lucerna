import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "./LanguageSwitch.tsx";
import { ServerStatus } from "./ServerStatus.tsx";

/** The name is not translated. */
const APP_NAME = "Lucerna";
const SOURCE_CODE_URL = "https://github.com/imprudent-coding/lucerna";

const DEMO_PATH = "/demo";
// Loaded only there, because it brings the vision engine and the map generator.
const DemoPage = lazy(() => import("./demo/DemoPage.tsx"));

export function App() {
  if (window.location.pathname.replace(/\/$/, "") !== DEMO_PATH) return <HomePage />;
  return (
    <Suspense>
      <DemoPage />
    </Suspense>
  );
}

function HomePage() {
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
        <a href={DEMO_PATH}>{t("app.demo")}</a>
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </>
  );
}
