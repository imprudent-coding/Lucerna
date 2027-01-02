import { languageSchema, type Language } from "@lucerna/schema";
import { lazy, Suspense, use, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BackendProvider } from "../backend/context.tsx";
import "../components/components.css";
import { ConfirmDialog } from "../components/dialogs.tsx";
import { MenuButton } from "../components/menu.tsx";
import { NotificationsProvider, useNotify } from "../components/notifications.tsx";
import { ErrorBoundary, ErrorPage, Loading } from "../components/states.tsx";
import { GmPage } from "../gm/GmPage.tsx";
import { chooseLanguage } from "../i18n/i18n.ts";
import { PlayersPage } from "../players/PlayersPage.tsx";
import { hrefOf, navigate, useRoute } from "../routes.ts";
import { createGmBackend, type GmBackend } from "./gm-backend.ts";
import { createPlayersBackend } from "./players-backend.ts";
import "./preview.css";
import { createSample } from "./sample.ts";
import { StartPage } from "./StartPage.tsx";
import { CAMPAIGN_ID, watchGm } from "./sync.ts";

const DemoPage = lazy(() => import("../demo/DemoPage.tsx"));

/** `page` is written in the HTML file of each address. */
export function Preview({ page }: { page: string | undefined }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<Loading />}>
        {page === "demo" ? (
          <>
            <Notice />
            <DemoPage homeHref={import.meta.env.BASE_URL} />
          </>
        ) : (
          <Pages />
        )}
      </Suspense>
    </ErrorBoundary>
  );
}

function Notice() {
  const { t } = useTranslation();
  return (
    <p className="preview-notice" role="note">
      {t("preview.notice")}
    </p>
  );
}

/** Without them the screens cannot talk to each other. Old browsers do not have them, whatever the types say. */
const isSupported = () => "locks" in navigator && typeof BroadcastChannel === "function";

/** The addresses are those of the application, for the two screens only. */
function Pages() {
  const { t, i18n } = useTranslation();
  const route = useRoute();
  const [playersBackend] = useState(createPlayersBackend);
  /** From the first time that the GM screen opens, until this page closes. */
  const [gmBackend, setGmBackend] = useState<Promise<GmBackend> | null>(null);
  const isGm = route.page === "table" && route.campaignId === CAMPAIGN_ID;
  if ((isGm || route.page === "players") && !isSupported()) {
    return (
      <ErrorPage title={t("preview.unsupported.title")} message={t("preview.unsupported.message")}>
        <a href="#/">{t("preview.startPage")}</a>
      </ErrorPage>
    );
  }
  // Not on the players' screen, which must not receive the campaign.
  if (isGm && !gmBackend) setGmBackend(openGmBackend(i18n));

  if (route.page === "players") {
    return (
      <BackendProvider backend={playersBackend}>
        <PlayersPage key={route.key} accessKey={route.key} />
        <PlayersNote />
      </BackendProvider>
    );
  }
  if (!isGm || !gmBackend) {
    return (
      <>
        <Notice />
        <StartPage />
      </>
    );
  }
  return (
    <>
      <Notice />
      <NotificationsProvider>
        <Suspense fallback={<Loading />}>
          <GmScreen opening={gmBackend} chosenSceneId={route.sceneId} />
        </Suspense>
      </NotificationsProvider>
    </>
  );
}

let opened: Promise<GmBackend> | undefined;
/** One for each page, as React can draw a component more than once before it keeps its state. */
const openGmBackend = (i18n: ReturnType<typeof useTranslation>["i18n"]) =>
  (opened ??= createGmBackend(createSample(i18n), i18n.language));

function GmScreen({
  opening,
  chosenSceneId,
}: {
  opening: Promise<GmBackend>;
  chosenSceneId: string | undefined;
}) {
  const backend = use(opening);
  return (
    <BackendProvider backend={backend}>
      <GmPage
        campaignId={CAMPAIGN_ID}
        chosenSceneId={chosenSceneId}
        controls={<PreviewMenu reset={backend.reset} />}
      />
    </BackendProvider>
  );
}

/** In the place of the account. */
function PreviewMenu({ reset }: Pick<GmBackend, "reset">) {
  const { t, i18n } = useTranslation();
  const notify = useNotify();
  const [isAsking, setIsAsking] = useState(false);
  return (
    <>
      <MenuButton
        label={t("preview.menu")}
        items={[
          ...languageSchema.options.map((language: Language) => ({
            label: t("language.name", { lng: language }),
            isChecked: i18n.language === language,
            onSelect: () => void chooseLanguage(i18n, language),
          })),
          { label: t("preview.reset.action"), onSelect: () => setIsAsking(true) },
        ]}
      >
        {t("preview.label")}
      </MenuButton>
      {isAsking && (
        <ConfirmDialog
          title={t("preview.reset.title")}
          confirmLabel={t("preview.reset.action")}
          onClose={() => setIsAsking(false)}
          onConfirm={async () => {
            const result = await reset(i18n.language);
            if (result.ok) {
              navigate({ page: "table", campaignId: CAMPAIGN_ID });
              notify.info(t("preview.reset.done"));
            }
            return result;
          }}
        >
          <p>{t("preview.reset.help")}</p>
        </ConfirmDialog>
      )}
    </>
  );
}

/** In a corner, small: the screen is to be seen as it will be on the television. */
function PlayersNote() {
  const { t } = useTranslation();
  const [isGmOpen, setIsGmOpen] = useState(true);
  useEffect(() => watchGm(setIsGmOpen), []);
  return (
    <p className="preview-players-note" role="note">
      {t("preview.label")}
      {!isGmOpen && (
        <a href={hrefOf({ page: "table", campaignId: CAMPAIGN_ID })} target="_blank" rel="noopener">
          {t("preview.openGm")}
        </a>
      )}
    </p>
  );
}
