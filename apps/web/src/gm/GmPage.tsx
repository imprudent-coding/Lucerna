import type { Point } from "@lucerna/engine";
import type { TableState } from "@lucerna/schema";
import { hasProvisionalGrid, moveBySquares, sortScenes } from "@lucerna/table";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { hrefOf, navigate } from "../routes.ts";
import { PANELS, TOKEN_ACTIONS, TOOLS, type TokenAction } from "./extensions.ts";
import { AmbientLightMenu } from "./AmbientLight.tsx";
import { Doors } from "./Doors.tsx";
import { CombatOnMap } from "./combat/CombatOnMap.tsx";
import { GmProvider } from "./combat/CombatProvider.tsx";
import { CreatureDialogs } from "./creatures/CreatureDialogs.tsx";
import { PlaceCreatures } from "./creatures/PlaceCreatures.tsx";
import { toggle, useCreatures } from "./creatures/use-creatures.ts";
import { SceneElements } from "./editor/SceneElements.tsx";
import { useSceneEdits } from "./editor/use-scene-edits.ts";
import type { Gm } from "./gm-context.ts";
import "./gm.css";
import { LayerContext } from "./layers.ts";
import { reportCamera, reportPointer, takeMapDrag, takeMapEvent } from "./map-events.ts";
import { DropZone } from "./scenes/DropZone.tsx";
import { MapImport } from "./scenes/MapImport.tsx";
import { NewSceneButton } from "./scenes/NewSceneButton.tsx";
import { useMapImport } from "./scenes/use-map-import.ts";
import { ConfirmShowScene } from "./players-screen/ShowScene.tsx";
import { FramedArea } from "./players-screen/FramedArea.tsx";
import { PlayersBar, ShowThisScene } from "./players-screen/PlayersBar.tsx";
import { SceneBadge } from "./players-screen/SceneBadge.tsx";
import { useShowScene } from "./players-screen/use-show-scene.ts";
import { SelectedTokens } from "./SelectedTokens.tsx";
import { isInside } from "./selection.ts";
import { SelectionBox } from "./SelectionBox.tsx";
import { useShortcuts } from "./shortcuts.ts";
import { Toolbar } from "./Toolbar.tsx";
import { useSelection } from "./use-selection.ts";
import { FogOnMap } from "./vision/FogOnMap.tsx";
import { PlayersPreview } from "./vision/PlayersPreview.tsx";
import { useVision } from "./vision/use-vision.ts";
import { VisionBar } from "./vision/VisionBar.tsx";
import { VisionNotes } from "./vision/VisionNotes.tsx";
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
  controls = <AccountMenu />,
}: {
  campaignId: string;
  /** The scene to prepare. Without one, or if it is gone, that of the players. */
  chosenSceneId: string | undefined;
  /** In the top bar. The public preview has no account. */
  controls?: ReactNode;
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
    <GmScreen
      table={table}
      state={content}
      connection={connection}
      chosenSceneId={chosenSceneId}
      controls={controls}
    />
  );
}

function GmScreen({
  table,
  state,
  connection,
  chosenSceneId,
  controls,
}: {
  chosenSceneId: string | undefined;
  controls: ReactNode;
  table: GmTable;
  state: TableState;
  connection: TableSnapshot<TableState>["connection"];
}) {
  const { t } = useTranslation();
  const notify = useNotify();
  const [view, setView] = useState<MapView | null>(null);
  const { canSelect, chosenIds, selectTokens, allowSelection } = useSelection();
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
  const { pending, moveTokens, stepTokens } = useTokenMoves(send);
  const removeTokens = useTokenRemoval(state, send);

  const savedScene =
    state.scenes.find(({ id }) => id === chosenSceneId) ??
    state.scene ??
    sortScenes(state.scenes)[0];
  const { scene, drawnScene, editing } = useSceneEdits(table, state, savedScene);
  const tokens = useMemo(
    () => (scene ? listSceneTokens(state, scene.id, positionsOf(pending)) : []),
    [state, scene, pending],
  );
  const mode = TOOLS.find((tool) => tool.kind === "mode" && tool.id === modeId);
  const selected = useMemo(
    () => tokens.filter(({ id }) => chosenIds.includes(id)),
    [tokens, chosenIds],
  );
  const selectedIds = useMemo(() => selected.map(({ id }) => id), [selected]);
  const focusMap = useCallback(() => mapFocus.current?.focus(), []);
  const { creatures, forget } = useCreatures({
    tokens,
    selected,
    selectTokens,
    canSelect,
    focusMap,
  });
  const select = useCallback(
    (tokenIds: readonly string[]) => {
      selectTokens(tokenIds);
      forget();
    },
    [selectTokens, forget],
  );
  const isSelectableNow =
    !creatures.placing && !(mode?.kind === "mode" && mode.usesArrows === true);
  if (canSelect !== isSelectableNow) allowSelection(isSelectableNow);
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
  const { showScene, asked, confirmShow, stopAsking } = useShowScene({
    state,
    scene,
    send,
    openScene,
  });
  const ActiveTool = mode?.kind === "mode" ? mode.Active : undefined;
  const isMovable = mode?.kind === "mode" && mode.movesTokens === true;
  const isPlayPaused = mode?.kind === "mode" && mode.pausesPlay === true;
  const vision = useVision({
    ...{ table, state, scene, tokens, isPlayPaused },
    isMapFree: modeId === "select" && !creatures.placing,
  });
  const { unseenIds } = vision;
  const model = useMemo(
    () =>
      drawnScene
        ? toGmMapModel(drawnScene, tokens, table.imageSource, {
            selectedIds,
            hasFocus: hasMapFocus,
            isMovable,
            hasGrid: !isGridHidden && !hasProvisionalGrid(drawnScene),
            unseenIds,
          })
        : null,
    [drawnScene, tokens, table, selectedIds, hasMapFocus, isMovable, isGridHidden, unseenIds],
  );
  const mapHelp = mode?.kind === "mode" ? mode.mapHelp : undefined;
  const isOnMap = mode?.kind === "mode" && mode.takesFocus === true;
  useEffect(() => {
    if (isOnMap) mapFocus.current?.focus();
  }, [isOnMap]);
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
    (squares: Point) => {
      if (!scene) return;
      const moves = moveBySquares(selected, squares, scene);
      const [first] = moves;
      if (!first) return;
      // The user has already been told about a refusal.
      stepTokens(scene.id, selectedIds, squares, moves).catch(() => undefined);
      if (view && !moves.some(({ position }) => isInside(position, view.visibleRect))) {
        view.centerOn(first.position, ANIMATED);
      }
    },
    [scene, selected, selectedIds, stepTokens, view],
  );

  const [menu, setMenu] = useState<{ tokenId: string; at: Point } | null>(null);
  const openTokenMenu = useCallback(
    (tokenId: string, at?: Point) => {
      const token = tokens.find(({ id }) => id === tokenId);
      if (!token || !canSelect) return;
      if (!selectedIds.includes(tokenId)) select([tokenId]);
      setMenu({ tokenId, at: at ?? view?.toClient(token.position) ?? [0, 0] });
    },
    [tokens, view, canSelect, selectedIds, select],
  );

  const gm = useMemo<Gm>(
    () => ({
      state,
      getState: () => table.getSnapshot().content ?? state,
      scene,
      editing,
      openScene,
      importMap,
      fileNameOf,
      confirmGrid,
      hideGrid,
      toolPanel,
      tokens,
      selected,
      canSelect,
      select,
      view,
      imageSource: table.imageSource,
      modeId,
      setMode,
      isPlayPaused,
      showScene,
      openTokenMenu,
      send,
      moveTokens,
      removeTokens,
      creatures,
      moveSelected,
      vision,
    }),
    [
      state,
      scene,
      editing,
      openScene,
      importMap,
      fileNameOf,
      confirmGrid,
      toolPanel,
      tokens,
      selected,
      canSelect,
      select,
      view,
      table,
      modeId,
      setMode,
      isPlayPaused,
      showScene,
      openTokenMenu,
      send,
      moveTokens,
      removeTokens,
      creatures,
      moveSelected,
      vision,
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
  /** For one selected token, or for all of them. */
  const runAction = ({ isFor, run, group }: TokenAction) => {
    const [token] = selected;
    if (selected.length > 1) group?.run(gm, selected);
    else if (token && isFor?.(token) !== false) run(gm, token);
  };
  const openSelected = () => {
    const main = TOKEN_ACTIONS.find(({ isMain }) => isMain);
    if (selected.length > 1) main?.group?.run(gm, selected);
    else openToken(selectedIds[0] ?? null);
  };
  const openSelectedMenu = () => {
    if (selectedIds[0] !== undefined) openTokenMenu(selectedIds[0]);
  };
  const menuToken = tokens.find(({ id }) => id === menu?.tokenId);

  const moveOrPan = (squares: Point) => {
    if (selected.length > 0) moveSelected(squares);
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
      run: () => select([]),
    },
    { keys: ["Enter"], name: t("gm.tokens.open"), run: openSelected },
    {
      keys: ["T"],
      name: t("gm.tokens.menu"),
      run: openSelectedMenu,
    },
    ...TOKEN_ACTIONS.flatMap((action) =>
      action.keys ? { keys: action.keys, name: action.name(t), run: () => runAction(action) } : [],
    ),
    // A tool with a panel needs it.
    ...(hasToolPanel ? [] : [{ keys: [PANEL_KEY], name: t("gm.panel"), run: togglePanel }]),
    ...TOOLS.flatMap((tool) =>
      tool.keys && !(tool.kind === "action" && tool.selects && !canSelect)
        ? {
            keys: tool.keys,
            name: tool.name(t),
            run: () => (tool.kind === "mode" ? setMode(tool.id) : tool.run(gm)),
          }
        : [],
    ),
  ]);

  return (
    <GmProvider gm={gm}>
      <div className="gm">
        <header className="gm-bar">
          <a href={hrefOf({ page: "campaigns" })} className="gm-back" title={t("campaigns.title")}>
            <BackIcon />
            <span>{t("campaigns.title")}</span>
          </a>
          <PageTitle>{state.campaign.name}</PageTitle>
          {scene && model && <AmbientLightMenu scene={scene} />}
          <PlayersBar />
          <VisionBar />
          <p
            className="gm-connection"
            role="status"
            title={t(`gm.connection.${connection}`)}
            data-connection={connection}
          >
            <span>{t(`gm.connection.${connection}`)}</span>
          </p>
          {controls}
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
        <VisionNotes />
        <Toolbar />
        <main className="gm-map" data-shown={scene && scene.id === state.scene?.id}>
          {model ? (
            <SceneMap
              model={model}
              isInteractive
              connection={connection}
              onView={setView}
              onClick={(event) => {
                if (takeMapEvent("onClick", event)) return;
                const { tokenId, source } = event;
                if (!source.shiftKey) select(tokenId === null ? [] : [tokenId]);
                else if (tokenId !== null) select(toggle(selectedIds, tokenId));
              }}
              onDoubleClick={(event) => {
                if (!takeMapEvent("onDoubleClick", event) && !event.source.shiftKey)
                  openToken(event.tokenId);
              }}
              onContextMenu={(event) => {
                if (takeMapEvent("onContextMenu", event) || event.tokenId === null) return;
                openTokenMenu(event.tokenId, [event.source.clientX, event.source.clientY]);
              }}
              onDrag={takeMapDrag}
              onPointerMove={reportPointer}
              onCameraChange={reportCamera}
              onTokensMove={(moves) => {
                // A token that was not selected moves alone.
                if (moves.some(({ id }) => !selectedIds.includes(id))) {
                  select(moves.map(({ id }) => id));
                }
                return moveTokens(moves);
              }}
            >
              {/* The keys work wherever the focus is. Here it has a place that says so. */}
              <div
                ref={mapFocus}
                className="gm-map-focus"
                // With `application`, a screen reader leaves the arrows to the tool.
                role={mapHelp ? "application" : "group"}
                tabIndex={0}
                aria-label={t("gm.map.label")}
                aria-description={mapHelp?.(t) ?? t("gm.map.help")}
                onFocus={() => setHasMapFocus(true)}
                onBlur={() => setHasMapFocus(false)}
                // From the keyboard only: the pointer does not reach this element.
                onContextMenu={(event) => {
                  event.preventDefault();
                  openSelectedMenu();
                }}
              />
              {drawnScene && <SceneElements scene={drawnScene} isEditing={isPlayPaused} />}
              <LayerContext value="tool">
                {creatures.placing ? (
                  <PlaceCreatures placing={creatures.placing} />
                ) : (
                  ActiveTool && <ActiveTool key={scene?.id} />
                )}
              </LayerContext>
              <FramedArea />
              <FogOnMap />
              <CombatOnMap />
              {isMovable && !creatures.placing && (
                <>
                  <SelectionBox />
                  {scene && <Doors key={scene.id} scene={scene} focusMap={focusMap} />}
                </>
              )}
              <SceneBadge />
              <SelectedTokens />
            </SceneMap>
          ) : (
            <EmptyState title={scene ? t("gm.map.noImage") : t("gm.map.noScene")}>
              <ShowThisScene />
              {!scene && (
                <>
                  <p>{t("gm.scenes.emptyHelp")}</p>
                  <NewSceneButton />
                </>
              )}
            </EmptyState>
          )}
          {vision.isWatching && (
            <LayerContext value="tool">
              <PlayersPreview connection={connection} />
            </LayerContext>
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
        {asked && <ConfirmShowScene scene={asked} onConfirm={confirmShow} onClose={stopAsking} />}
        {menu && menuToken && (
          <Menu
            key={menu.tokenId}
            label={
              selected.length > 1
                ? t("gm.tokens.selected", { count: selected.length })
                : t("gm.tokens.menuOf", { name: menuToken.creature.name })
            }
            at={menu.at}
            onClose={() => setMenu(null)}
            items={
              selected.length > 1
                ? TOKEN_ACTIONS.flatMap(({ group }) => group?.choices(gm, selected, t) ?? []).map(
                    ({ run, ...choice }) => ({ ...choice, onSelect: run }),
                  )
                : actionsOf(menuToken).flatMap(({ name, run, choices, isDangerous }) =>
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
                  )
            }
          />
        )}
      </div>
    </GmProvider>
  );
}
