import type { PlayersView } from "@lucerna/schema";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BackendError, PlayersTable, TableSnapshot } from "../backend/backend.ts";
import { useBackend, useTable } from "../backend/context.tsx";
import { useErrorText } from "../components/error-text.ts";
import { SceneMap } from "../map/SceneMap.tsx";
import type { MapView } from "../rendering/map-view.ts";
import "./players.css";
import { toShownMap, toShownMarks } from "./players-model.ts";
import { PlayersSight } from "./players-sight.ts";
import { WithTurnOrder } from "./TurnOrder.tsx";
import { useFullScreen, useLasting, usePointerAwake, useWakeLock } from "./use-screen.ts";

/** A restart of the server or a short loss of the network is over sooner. */
const LOST_MS = 6000;

/** The shared screen: what the backend sends for it, and no controls. */
export function PlayersPage({ accessKey }: { accessKey: string }) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const [table] = useState(() => backend.openPlayersTable(accessKey));
  const { connection, content, error } = useTable(table);
  const isLost = useLasting(connection === "connecting" || connection === "reconnecting", LOST_MS);
  const isAwake = usePointerAwake();
  const canOpenFullScreen = useFullScreen();
  useWakeLock();

  const language = content?.language;
  useEffect(() => {
    if (language) void i18n.changeLanguage(language);
  }, [i18n, language]);
  // The title of a page of the GM could still be there.
  useEffect(() => {
    document.title = t("app.title");
  }, [t]);

  return (
    <main
      className={isAwake ? "players" : "players players-idle"}
      onContextMenu={(event) => event.preventDefault()}
    >
      {error ? (
        <Closed error={error} />
      ) : content ? (
        <Shown view={content} connection={connection} findImage={table.imageSource} />
      ) : (
        <p className="players-message" role="status">
          {isLost ? t("players.noAnswer") : t("players.connecting")}
        </p>
      )}
      {content && isLost && (
        <p className="players-lost" role="status">
          {t("players.lost")}
        </p>
      )}
      {isAwake && canOpenFullScreen && (
        <p className="players-hint">{t("players.fullScreenHint")}</p>
      )}
    </main>
  );
}

function Closed({ error }: { error: BackendError }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  return (
    <div className="players-message">
      <h1>{t("players.unavailable")}</h1>
      <p>
        {error.code === "unsupported_protocol_version" ? t("players.updated") : errorText(error)}
      </p>
    </div>
  );
}

function Shown({
  view,
  connection,
  findImage,
}: {
  view: PlayersView;
  connection: TableSnapshot<unknown>["connection"];
  findImage: PlayersTable["imageSource"];
}) {
  const { t } = useTranslation();
  const [sight] = useState(() => new PlayersSight());
  const model = useMemo(() => toShownMap(view, findImage, sight), [view, findImage, sight]);
  const [map, setMap] = useState<MapView | null>(null);
  useEffect(() => {
    // While the screen is frozen, the tokens stay as they were.
    if (view.stage !== "frozen") map?.markTokens(toShownMarks(view));
  }, [map, view]);
  // While the screen is frozen, the map keeps its last image. A page just opened has none.
  const [hasMap, setHasMap] = useState(model !== null);
  if (view.stage !== "frozen" && hasMap !== (model !== null)) setHasMap(model !== null);
  if (view.stage === "frozen" && !hasMap) {
    return <p className="players-message">{t("players.paused")}</p>;
  }
  if (model || view.stage === "frozen") {
    return (
      <WithTurnOrder view={view} findImage={findImage}>
        <SceneMap model={model} isInteractive={false} connection={connection} onView={setMap} />
      </WithTurnOrder>
    );
  }
  return <p className="players-message">{t("players.waiting")}</p>;
}
