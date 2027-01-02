import type { Point } from "@lucerna/engine";
import type { TableState } from "@lucerna/schema";
import { sortScenes } from "@lucerna/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccountMenu } from "../accounts/AccountMenu.tsx";
import type { CommandInput, GmTable, TableSnapshot } from "../backend/backend.ts";
import { useBackend, useTable } from "../backend/context.tsx";
import { IconButton } from "../components/buttons.tsx";
import { useErrorText } from "../components/error-text.ts";
import { BackIcon, PanelIcon } from "../components/icons.tsx";
import { Menu } from "../components/menu.tsx";
import { useNotify } from "../components/notifications.tsx";
import { PageTitle } from "../components/page.tsx";
import { EmptyState, ErrorPage, Loading } from "../components/states.tsx";
import { Tabs } from "../components/tabs.tsx";
import { listSceneTokens, toGmMapModel, type SceneToken } from "../map/map-model.ts";
import { SceneMap } from "../map/SceneMap.tsx";
import type { MapView } from "../rendering/map-view.ts";
import { snapToken } from "../rendering/squares.ts";
import { hrefOf, navigate } from "../routes.ts";
import { PANELS, TOKEN_ACTIONS, TOOLS } from "./extensions.ts";
import { CreatureDialogs } from "./creatures/CreatureDialogs.tsx";
import { PlaceCreatures } from "./creatures/PlaceCreatures.tsx";
import { useCreatures } from "./creatures/use-creatures.ts";
import { GmContext, type Gm } from "./gm-context.ts";
import "./gm.css";
import { LayerContext } from "./layers.ts";
import { reportCamera, reportPointer, takeMapDrag, takeMapEvent } from "./map-events.ts";
import { DropZone } from "./scenes/DropZone.tsx";
import { hasUnknownGrid } from "./scenes/first-grid.ts";
import { MapImport } from "./scenes/MapImport.tsx";
import { NewSceneButton } from "./scenes/NewSceneButton.tsx";
import { useMapImport } from "./scenes/use-map-import.ts";
import { SelectedToken } from "./SelectedToken.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Toolbar } from "./Toolbar.tsx";
import { useTokenRemoval } from "./use-token-removal.ts";
import { positionsOf, useTokenMoves } from "./use-token-moves.ts";

/** How far an arrow key moves the view, in pixels of the page. */
const PAN_STEP = 80;
const ANIMATED = { animate: true };
const PANEL_KEY = "P";

/** The table of one campaign. */
export function GmPage({
  campaignId,
  chosenSceneId,
}: {
  campaignId: string;
  /** The scene to prepare. Without one, or if it is gone, that of the players. */
  chosenSceneId: string | undefined;
}) {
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
  return (
    <GmScreen table={table} state={content} connection={connection} chosenSceneId={chosenSceneId} />
  );
}

function GmScreen({
  table,
  state,
  connection,
  chosenSceneId,
}: {
  chosenSceneId: string | undefined;
  table: GmTable;
  state: TableState;
  connection: TableSnapshot<TableState>["connection"];
}) {
  const { t } = useTranslation();
  const notify = useNotify();
  const [view, setView] = useState<MapView | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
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
  // Without scenes, the first thing to do is there.
  const [panelId, setPanelId] = useState(
    state.scenes.length > 0 ? (PANELS[0]?.id ?? "") : "scenes",
  );
  const [isGridHidden, hideGrid] = useState(false);
  const [toolPanel, setToolPanel] = useState<HTMLElement | null>(null);
  const mapFocus = useRef<HTMLDivElement>(null);

  const send = useCallback(
    async (command: CommandInput, { isSilent = false } = {}) => {
      const result = await table.send(command);
      if (!result.ok && !isSilent) notify.error(result.error);
      return result;
    },
    [table, notify],
  );
  const { pending, moveTokens } = useTokenMoves(send);
  const removeToken = useTokenRemoval(state.tokens, send);

  const scene =
    state.scenes.find(({ id }) => id === chosenSceneId) ??
    state.scene ??
    sortScenes(state.scenes)[0];
  const tokens = useMemo(
    () => (scene ? listSceneTokens(state, scene.id, positionsOf(pending)) : []),
    [state, scene, pending],
  );
  const selected = tokens.find(({ id }) => id === chosenId);
  const selectedId = selected?.id ?? null;
  const { creatures, forget } = useCreatures({
    tokens,
    selectedTokenId: selectedId,
    selectToken: setChosenId,
    focusMap: useCallback(() => mapFocus.current?.focus(), []),
  });
  const select = useCallback(
    (tokenId: string | null) => {
      setChosenId(tokenId);
      forget();
    },
    [forget],
  );
  const { stopPlacing } = creatures;
  const setMode = useCallback(
    (id: string) => {
      setModeId(id);
      stopPlacing();
    },
    [stopPlacing],
  );
  const lastScene = useRef(scene);
  useEffect(() => {
    const last = lastScene.current;
    lastScene.current = scene;
    if (!last || last.id === scene?.id || state.scenes.some(({ id }) => id === last.id)) return;
    // Another one has taken its place on the map: a tool must not go on there.
    setMode("select");
    notify.info(t("gm.scenes.deleted", { name: last.name }));
  }, [scene, state.scenes, setMode, notify, t]);
  const campaignId = state.campaign.id;
  const openScene = useCallback(
    (sceneId: string) => {
      setMode("select");
      navigate({ page: "table", campaignId, sceneId });
    },
    [campaignId, setMode],
  );
  const { importing, importMap, fileNameOf, confirmGrid, closeImport, finishImport } = useMapImport(
    openScene,
    setMode,
  );
  const mode = TOOLS.find((tool) => tool.kind === "mode" && tool.id === modeId);
  const ActiveTool = mode?.kind === "mode" ? mode.Active : undefined;
  const isMovable = mode?.kind === "mode" && mode.movesTokens === true;
  const model = useMemo(
    () =>
      scene
        ? toGmMapModel(scene, tokens, table.imageSource, {
            selectedId,
            hasFocus: hasMapFocus,
            isMovable,
            hasGrid: !isGridHidden && !hasUnknownGrid(scene),
          })
        : null,
    [scene, tokens, table, selectedId, hasMapFocus, isMovable, isGridHidden],
  );
  const hasToolPanel = model !== null && mode?.kind === "mode" && mode.hasPanel === true;
  const isPanelShown = isPanelOpen || hasToolPanel;
  useEffect(() => {
    if (!hasToolPanel) return;
    const map = mapFocus.current;
    return () => {
      // The focus was in the panel that has just gone.
      if (document.activeElement === document.body) map?.focus();
    };
  }, [hasToolPanel]);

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

  const [menu, setMenu] = useState<{ tokenId: string; at: Point } | null>(null);
  const openTokenMenu = useCallback(
    (tokenId: string, at?: Point) => {
      const token = tokens.find(({ id }) => id === tokenId);
      if (!token) return;
      select(tokenId);
      setMenu({ tokenId, at: at ?? view?.toClient(token.position) ?? [0, 0] });
    },
    [tokens, view, select],
  );

  const gm = useMemo<Gm>(
    () => ({
      state,
      getState: () => table.getSnapshot().content ?? state,
      scene,
      openScene,
      importMap,
      fileNameOf,
      confirmGrid,
      hideGrid,
      toolPanel,
      tokens,
      selectedId,
      select,
      view,
      imageSource: table.imageSource,
      modeId,
      setMode,
      openTokenMenu,
      send,
      moveTokens,
      removeToken,
      creatures,
      moveSelected,
    }),
    [
      state,
      scene,
      openScene,
      importMap,
      fileNameOf,
      confirmGrid,
      toolPanel,
      tokens,
      selectedId,
      select,
      view,
      table,
      modeId,
      setMode,
      openTokenMenu,
      send,
      moveTokens,
      removeToken,
      creatures,
      moveSelected,
    ],
  );

  const actionsOf = (token: SceneToken | undefined) =>
    token ? TOKEN_ACTIONS.filter(({ isFor }) => !isFor || isFor(token)) : [];
  const openToken = (tokenId: string | null) => {
    const token = tokens.find(({ id }) => id === tokenId);
    if (token)
      actionsOf(token)
        .find(({ isMain }) => isMain)
        ?.run(gm, token);
  };
  const menuToken = tokens.find(({ id }) => id === menu?.tokenId);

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
      // During a drag the map takes this key.
      run: () => select(null),
    },
    { keys: ["Enter"], name: t("gm.tokens.open"), run: () => openToken(selectedId) },
    {
      keys: ["T"],
      name: t("gm.tokens.menu"),
      run: () => {
        if (selectedId !== null) openTokenMenu(selectedId);
      },
    },
    ...TOKEN_ACTIONS.flatMap(({ keys, name, isFor, run }) =>
      keys
        ? {
            keys,
            name: name(t),
            run: () => {
              if (selected && isFor?.(selected) !== false) run(gm, selected);
            },
          }
        : [],
    ),
    // A tool with a panel needs it.
    ...(hasToolPanel ? [] : [{ keys: [PANEL_KEY], name: t("gm.panel"), run: togglePanel }]),
    ...TOOLS.flatMap((tool) =>
      tool.keys
        ? {
            keys: tool.keys,
            name: tool.name(t),
            run: () => (tool.kind === "mode" ? setMode(tool.id) : tool.run(gm)),
          }
        : [],
    ),
  ]);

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
            aria-expanded={isPanelShown}
            disabled={hasToolPanel}
            onClick={togglePanel}
          />
        </header>
        <Toolbar />
        <main className="gm-map">
          {model ? (
            <SceneMap
              model={model}
              isInteractive
              connection={connection}
              onView={setView}
              onClick={(event) => {
                if (!takeMapEvent("onClick", event)) select(event.tokenId);
              }}
              onDoubleClick={(event) => {
                if (!takeMapEvent("onDoubleClick", event)) openToken(event.tokenId);
              }}
              onContextMenu={(event) => {
                if (takeMapEvent("onContextMenu", event) || event.tokenId === null) return;
                openTokenMenu(event.tokenId, [event.source.clientX, event.source.clientY]);
              }}
              onDrag={takeMapDrag}
              onPointerMove={reportPointer}
              onCameraChange={reportCamera}
              onTokensMove={(moves) => {
                if (moves[0]) select(moves[0].id);
                return moveTokens(moves);
              }}
            >
              {/* The keys work wherever the focus is. Here it has a place that says so. */}
              <div
                ref={mapFocus}
                className="gm-map-focus"
                role="group"
                tabIndex={0}
                aria-label={t("gm.map.label")}
                aria-description={t("gm.map.help")}
                onFocus={() => setHasMapFocus(true)}
                onBlur={() => setHasMapFocus(false)}
                // From the keyboard only: the pointer does not reach this element.
                onContextMenu={(event) => {
                  event.preventDefault();
                  if (selectedId !== null) openTokenMenu(selectedId);
                }}
              />
              <LayerContext value="tool">
                {creatures.placing ? (
                  <PlaceCreatures placing={creatures.placing} />
                ) : (
                  ActiveTool && <ActiveTool key={scene?.id} />
                )}
              </LayerContext>
              <SelectedToken />
            </SceneMap>
          ) : (
            <EmptyState title={scene ? t("gm.map.noImage") : t("gm.map.noScene")}>
              {!scene && (
                <>
                  <p>{t("gm.scenes.emptyHelp")}</p>
                  <NewSceneButton />
                </>
              )}
            </EmptyState>
          )}
        </main>
        {hasToolPanel && (
          <aside ref={setToolPanel} className="gm-panel" aria-label={mode.name(t)} />
        )}
        {isPanelOpen && !hasToolPanel && (
          <aside ref={panel} className="gm-panel" aria-label={t("gm.panel")}>
            <Tabs
              label={t("gm.panel")}
              tabs={PANELS.map(({ id, name, Content }) => ({
                id,
                label: name(t),
                content: (
                  <LayerContext value="panel">
                    <Content />
                  </LayerContext>
                ),
              }))}
              selectedId={panelId}
              onSelect={setPanelId}
            />
          </aside>
        )}
        <DropZone />
        {importing && <MapImport request={importing} onClose={closeImport} onDone={finishImport} />}
        <CreatureDialogs />
        {menu && menuToken && (
          <Menu
            key={menu.tokenId}
            label={t("gm.tokens.menuOf", { name: menuToken.creature.name })}
            at={menu.at}
            onClose={() => setMenu(null)}
            items={actionsOf(menuToken).flatMap(({ name, run, choices, isDangerous }) =>
              choices
                ? choices(gm, menuToken, t).map(({ run: choose, ...choice }) => ({
                    ...choice,
                    onSelect: choose,
                  }))
                : {
                    label: name(t),
                    onSelect: () => run(gm, menuToken),
                    ...(isDangerous && { isDangerous }),
                  },
            )}
          />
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
