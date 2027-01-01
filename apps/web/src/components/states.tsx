import { Component, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./buttons.tsx";
import { Page } from "./page.tsx";

export function Loading() {
  const { t } = useTranslation();
  return (
    <p className="loading" role="status">
      {t("common.loading")}
    </p>
  );
}

/** In the place of a list or of a map that has nothing yet. */
export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

/** A whole page that says what is wrong. The children are the ways out. */
export function ErrorPage({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children?: ReactNode;
}) {
  return (
    <Page title={title}>
      <p>{message}</p>
      <div className="actions">{children}</div>
    </Page>
  );
}

/** Instead of an empty window, if a component throws. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { hasFailed: boolean }> {
  override state = { hasFailed: false };

  static getDerivedStateFromError() {
    return { hasFailed: true };
  }

  override render() {
    return this.state.hasFailed ? <CrashPage /> : this.props.children;
  }
}

function CrashPage() {
  const { t } = useTranslation();
  return (
    <ErrorPage title={t("page.crash.title")} message={t("page.crash.message")}>
      <Button kind="primary" onClick={() => window.location.reload()}>
        {t("page.crash.reload")}
      </Button>
    </ErrorPage>
  );
}
