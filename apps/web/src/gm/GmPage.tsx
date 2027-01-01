import type { Point } from "@lucerna/engine";
import type { TableState } from "@lucerna/schema";
import { sortScenes } from "@lucerna/table";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountMenu } from "../accounts/AccountMenu.tsx";
import type { CommandInput, GmTable, TableSnapshot } from "../backend/backend.ts";
import { useBackend, useTable } from "../backend/context.tsx";
import { IconButton } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { BackIcon, PanelIcon } from "../components/icons.tsx";
import { useNotify } from "../components/notifications.tsx";
import { PageTitle } from "../components/page.tsx";
import { EmptyState, ErrorPage, Loading } from "../components/states.tsx";
import { Tabs } from "../components/tabs.tsx";
import { listSceneTokens, toGmMapModel } from "../map/map-model.ts";
import { SceneMap } from "../map/SceneMap.tsx";
import type { MapView } from "../rendering/map-view.ts";
import { snapToken } from "../rendering/squares.ts";
import { hrefOf } from "../routes.ts";
import { PANELS, TOOLS } from "./extensions.ts";
import { GmContext, type Gm } from "./gm-context.ts";
import "./gm.css";
import { SelectedToken } from "./SelectedToken.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Toolbar } from "./Toolbar.tsx";
import { positionsOf, useTokenMoves } from "./use-token-moves.ts";

/** How far an arrow key moves the view, in pixels of the page. */
const PAN_STEP = 80;
const ANIMATED = { animate: true };
const PANEL_KEY = "P";

/** The table of one campaign. */
export function GmPage({ campaignId }: { campaignId: string }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const backend = useBackend();
  const [table] = useState(() => backend.openGmTable(campaignId));
  const { connection, content, error } = useTable(table);

  if (error) {
    return (
      <ErrorPage title={t("gm.unavailable")} message={errorText(error)}>
        <a href={hrefOf({ page: "campaigns" })}>{t("campaigns.title")}</a>
      </ErrorPage>
    );
  }
  if (!content) return <Loading />;
  return <GmScreen table={table} state={content} connection={connection} />;
}

function GmScreen({
  table,
  state,
  connection,
}: {
  table: GmTable;
  state: TableState;
  connection: TableSnapshot<TableState>["connection"];
}) {
  const { t } = useTranslation();
  const notify = useNotify();
  const [view, setView] = useState<MapView | null>(null);
  const [chosenId, select] = useState<string | null>(null);
  const [hasMapFocus, setHasMapFocus] = useState(false);
  const [modeId, setModeId] = useState("select");
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const panelButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const togglePanel = () => {
    // Otherwise the focus would disappear with what is inside.
    if (panel.current?.contains(document.activeElement)) panelButton.current?.focus();
    setIsPanelOpen(!isPanelOpen);
  };
  const [panelId, setPanelId] = useState(PANELS[0]?.id ?? "");

  const send = useCallback(
    async (command: CommandInput) => {
      const result = await table.send(command);
      if (!result.ok) notify.error(result.error);
      return result;
    },
    [table, notify],
  );
  const { pending, moveTokens } = useTokenMoves(send);

  const scene = state.scene ?? sortScenes(state.scenes)[0];
  const tokens = useMemo(
    () => (scene ? listSceneTokens(state, scene.id, positionsOf(pending)) : []),
    [state, scene, pending],
  );
  const selected = tokens.find(({ id }) => id === chosenId);
  const selectedId = selected?.id ?? null;
  const model = useMemo(
    () =>
      scene
        ? toGmMapModel(scene, tokens, table.imageSource, { selectedId, hasFocus: hasMapFocus })
        : null,
    [scene, tokens, table, selectedId, hasMapFocus],
  );

  const moveSelected = useCallback(
    ([columns, rows]: Point) => {
      if (!scene || !selected) return;
      const [x, y] = selected.position;
      const { size } = scene.grid;
      const target: Point = [x + columns * size, y + rows * size];
      const position = snapToken(target, selected.size, scene.image, scene.grid);
      if (position[0] === x && position[1] === y) return;
      // The user has already been told about a refusal.
      moveTokens([{ id: selected.id, position }]).catch(() => undefined);
      if (view && !isInside(position, view.visibleRect)) view.centerOn(position, ANIMATED);
    },
    [scene, selected, moveTokens, view],
  );

  const gm = useMemo<Gm>(
    () => ({
      state,
      scene,
      tokens,
      selectedId,
      select,
      view,
      imageSource: table.imageSource,
      send,
      moveTokens,
      moveSelected,
    }),
    [state, scene, tokens, selectedId, view, table, send, moveTokens, moveSelected],
  );

  const moveOrPan = (squares: Point) => {
    if (selected) moveSelected(squares);
    else view?.panBy(squares[0] * PAN_STEP, squares[1] * PAN_STEP);
  };
  useShortcuts([
    { keys: ["ArrowLeft"], name: t("gm.keys.left"), run: () => moveOrPan([-1, 0]) },
    { keys: ["ArrowRight"], name: t("gm.keys.right"), run: () => moveOrPan([1, 0]) },
    { keys: ["ArrowUp"], name: t("gm.keys.up"), run: () => moveOrPan([0, -1]) },
    { keys: ["ArrowDown"], name: t("gm.keys.down"), run: () => moveOrPan([0, 1]) },
    {
      keys: ["Escape"],
      name: t("gm.keys.escape"),
      run: () => {
        if (!view?.cancelDrag()) select(null);
      },
    },
    { keys: [PANEL_KEY], name: t("gm.panel"), run: togglePanel },
    ...TOOLS.flatMap((tool) =>
      tool.keys
        ? {
            keys: tool.keys,
            name: tool.name(t),
            run: () => (tool.kind === "mode" ? setModeId(tool.id) : tool.run(gm)),
          }
        : [],
    ),
  ]);

  const mode = TOOLS.find((tool) => tool.kind === "mode" && tool.id === modeId);
  const ActiveTool = mode?.kind === "mode" ? mode.Active : undefined;

  return (
    <GmContext value={gm}>
      <div className="gm">
        <header className="gm-bar">
          <a href={hrefOf({ page: "campaigns" })} className="gm-back">
            <BackIcon />
            {t("campaigns.title")}
          </a>
          <PageTitle>{state.campaign.name}</PageTitle>
          <p className="gm-connection" role="status" data-connection={connection}>
            {t(`gm.connection.${connection}`)}
          </p>
          <AccountMenu />
          <IconButton
            ref={panelButton}
            label={t("gm.panel")}
            shortcut={PANEL_KEY}
            icon={<PanelIcon />}
            tooltipSide="bottom-left"
            aria-expanded={isPanelOpen}
            onClick={togglePanel}
          />
        </header>
        <Toolbar modeId={modeId} onMode={setModeId} />
        <main className="gm-map">
          {model ? (
            <SceneMap
              model={model}
              isInteractive
              onView={setView}
              onClick={({ tokenId }) => select(tokenId)}
              onTokensMove={(moves) => {
                if (moves[0]) select(moves[0].id);
                return moveTokens(moves);
              }}
            >
              {/* The keys work wherever the focus is. Here it has a place that says so. */}
              <div
                className="gm-map-focus"
                role="group"
                tabIndex={0}
                aria-label={t("gm.map.label")}
                aria-description={t("gm.map.help")}
                onFocus={() => setHasMapFocus(true)}
                onBlur={() => setHasMapFocus(false)}
              />
              {ActiveTool && <ActiveTool />}
              <SelectedToken />
            </SceneMap>
          ) : (
            <EmptyState title={scene ? t("gm.map.noImage") : t("gm.map.noScene")} />
          )}
        </main>
        {isPanelOpen && (
          <aside ref={panel} className="gm-panel" aria-label={t("gm.panel")}>
            <Tabs
              label={t("gm.panel")}
              tabs={PANELS.map(({ id, name, Content }) => ({
                id,
                label: name(t),
                content: <Content />,
              }))}
              selectedId={panelId}
              onSelect={setPanelId}
            />
          </aside>
        )}
      </div>
    </GmContext>
  );
}

function isInside(
  [x, y]: Point,
  rect: { x: number; y: number; width: number; height: number },
): boolean {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}
