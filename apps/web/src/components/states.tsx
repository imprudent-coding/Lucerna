import { Component, useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Result } from "../backend/backend.ts";
import { Button } from "./buttons.tsx";
import { useErrorText } from "./error-text.ts";
import { Page } from "./page.tsx";

export function Loading() {
  const { t } = useTranslation();
  return (
    <p className="loading" role="status">
      {t("common.loading")}
    </p>
  );
}

/** What was asked with `useLoaded`, or why there is none. */
export function Loaded<Value>({
  result,
  onRetry,
  children,
}: {
  result: Result<Value> | null;
  onRetry: () => void;
  children: (value: Value) => ReactNode;
}) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  useEffect(() => {
    // What had the focus is no longer in the list.
    if (result && document.activeElement === document.body) {
      document.querySelector<HTMLElement>("main h1")?.focus();
    }
  }, [result]);
  if (!result) return <Loading />;
  if (result.ok) return children(result.value);
  return (
    <div className="actions">
      <p role="alert">{errorText(result.error)}</p>
      <Button onClick={onRetry}>{t("common.retry")}</Button>
    </div>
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
