import { useTranslation } from "react-i18next";
import { LoginPage } from "./accounts/LoginPage.tsx";
import { SessionProvider, useSession } from "./accounts/session.tsx";
import { SettingsPage } from "./accounts/SettingsPage.tsx";
import { SetupPage } from "./accounts/SetupPage.tsx";
import { UsersPage } from "./accounts/UsersPage.tsx";
import type { Backend } from "./backend/backend.ts";
import { BackendProvider } from "./backend/context.tsx";
import { CampaignsPage } from "./campaigns/CampaignsPage.tsx";
import "./components/components.css";
import { NotificationsProvider } from "./components/notifications.tsx";
import { ErrorBoundary, ErrorPage } from "./components/states.tsx";
import { GmPage } from "./gm/GmPage.tsx";
import { PlayersPage } from "./players/PlayersPage.tsx";
import { hrefOf, Redirect, useRoute, type Route } from "./routes.ts";

export function App({ backend }: { backend: Backend }) {
  return (
    <ErrorBoundary>
      <BackendProvider backend={backend}>
        <Pages />
      </BackendProvider>
    </ErrorBoundary>
  );
}

function Pages() {
  const route = useRoute();
  if (route.page === "players") return <PlayersPage key={route.key} accessKey={route.key} />;
  if (route.page === "not_found") return <NotFoundPage />;
  return (
    // Not around the players' screen, which never shows them.
    <NotificationsProvider>
      <SessionProvider>
        <GmPages route={route} />
      </SessionProvider>
    </NotificationsProvider>
  );
}

/** Shows a page of the GM, or goes where the login says. */
function GmPages({ route }: { route: Exclude<Route, { page: "players" | "not_found" }> }) {
  const { state } = useSession();
  if (state.status === "setup") {
    if (route.page !== "setup") return <Redirect to={{ page: "setup" }} />;
    return <SetupPage isConfigured={state.isConfigured} />;
  }
  if (state.status === "logged_out") {
    if (route.page === "login") return <LoginPage hasEnded={state.reason === "ended"} />;
    const isReturning = state.reason !== "left" && route.page !== "setup";
    return <Redirect to={isReturning ? { page: "login", next: route } : { page: "login" }} />;
  }
  switch (route.page) {
    case "login":
      return <Redirect to={route.next ?? { page: "campaigns" }} />;
    case "setup":
      return <Redirect to={{ page: "campaigns" }} />;
    case "campaigns":
      return <CampaignsPage />;
    case "users":
      return <UsersPage />;
    case "settings":
      return <SettingsPage />;
    case "table":
      return (
        <GmPage
          key={route.campaignId}
          campaignId={route.campaignId}
          chosenSceneId={route.sceneId}
        />
      );
  }
}

function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <ErrorPage title={t("page.notFound.title")} message={t("page.notFound.message")}>
      <a href={hrefOf({ page: "campaigns" })}>{t("campaigns.title")}</a>
    </ErrorPage>
  );
}
