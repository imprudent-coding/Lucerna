import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import "./preview.css";
import { StartPage } from "./StartPage.tsx";

const MapPage = lazy(() => import("./MapPage.tsx"));
const DemoPage = lazy(() => import("../demo/DemoPage.tsx"));

/** `page` is written in the HTML file of each address. */
export function Preview({ page }: { page: string | undefined }) {
  const { t } = useTranslation();
  return (
    <>
      <p className="preview-notice" role="note">
        {t("preview.notice")}
      </p>
      <Suspense>
        {page === "map" ? (
          <MapPage />
        ) : page === "demo" ? (
          <DemoPage homeHref={import.meta.env.BASE_URL} />
        ) : (
          <StartPage />
        )}
      </Suspense>
    </>
  );
}
