import type { PlayersView } from "@lucerna/schema";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useBackend, useTable } from "../backend/context.tsx";
import { useErrorText } from "../components/error-text.ts";
import { ErrorPage, Loading } from "../components/states.tsx";
import { toPlayersMapModel } from "../map/map-model.ts";
import { SceneMap } from "../map/SceneMap.tsx";
import "./players.css";

/** The shared screen: what the backend sends for it, and no controls. */
export function PlayersPage({ accessKey }: { accessKey: string }) {
  const { t, i18n } = useTranslation();
  const errorText = useErrorText();
  const backend = useBackend();
  const [table] = useState(() => backend.openPlayersTable(accessKey));
  const { content, error } = useTable(table);

  const language = content?.language;
  useEffect(() => {
    if (language) void i18n.changeLanguage(language);
  }, [i18n, language]);

  if (error) {
    return <ErrorPage title={t("players.unavailable")} message={errorText(error)} />;
  }
  if (!content) return <Loading />;
  return <PlayersTableView view={content} findImage={table.imageSource} />;
}

function PlayersTableView({
  view,
  findImage,
}: {
  view: PlayersView;
  findImage: Parameters<typeof toPlayersMapModel>[1];
}) {
  const { t } = useTranslation();
  const model = useMemo(
    () => (view.stage === "table" ? toPlayersMapModel(view, findImage) : null),
    [view, findImage],
  );
  return (
    <main className="players">
      {/* While the screen is frozen, the map keeps its last image. */}
      {model || view.stage === "frozen" ? (
        <SceneMap model={model} isInteractive={false} />
      ) : (
        <p className="players-waiting">{t("players.waiting")}</p>
      )}
    </main>
  );
}
