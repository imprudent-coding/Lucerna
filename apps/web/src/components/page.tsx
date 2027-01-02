import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitch } from "../LanguageSwitch.tsx";
import { APP_NAME, SOURCE_CODE_URL } from "../links.ts";

/** The main heading. It names the window too, and takes the focus when the page appears. */
export function PageTitle({ children: title }: { children: string }) {
  const { t, i18n } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  // The language too: a change of it writes the title of the application.
  useEffect(() => {
    document.title = t("app.pageTitle", { page: title });
  }, [t, title, i18n.language]);
  return (
    <h1 ref={heading} tabIndex={-1}>
      {title}
    </h1>
  );
}

/** A page of text and forms. The screens with a map have their own layout. */
export function Page({
  title,
  navigation,
  controls = <LanguageSwitch />,
  children,
}: {
  title: string;
  /** Beside the name of the program. */
  navigation?: ReactNode;
  /** In the top right corner. */
  controls?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="page">
      <header className="page-header">
        <span className="page-brand">{APP_NAME}</span>
        {navigation}
        <div className="page-controls">{controls}</div>
      </header>
      <main>
        <PageTitle>{title}</PageTitle>
        {children}
      </main>
      <footer>
        <a href={SOURCE_CODE_URL}>{t("app.sourceCode")}</a>
      </footer>
    </div>
  );
}
