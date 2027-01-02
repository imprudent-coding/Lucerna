// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { Language } from "@lucerna/schema";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import type { GmPanel, GmTool } from "../src/gm/extensions.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import {
  createMapView,
  type MapDragEvent,
  type MapPointerEvent,
  type MapView,
  type MapViewOptions,
} from "../src/rendering/map-view.ts";

/** A tool and a panel of the tests, beside the real ones. */
const probe = vi.hoisted(() => ({
  toolKey: vi.fn(),
  panelKey: vi.fn(),
  click: vi.fn<(event: MapPointerEvent) => boolean | void>(),
  drag: vi.fn<(event: MapDragEvent) => boolean | void>(),
  pointer: vi.fn(),
}));
const probeShapes = vi.hoisted(() => [
  { id: "area", kind: "rect" as const, rect: { x: 0, y: 0, width: 70, height: 70 } },
]);
vi.mock("../src/gm/extensions.ts", async (importActual) => {
  const actual = await importActual<typeof import("../src/gm/extensions.ts")>();
  const { useShortcuts } = await import("../src/gm/shortcuts.ts");
  const { useMapCursor, useMapEvents } = await import("../src/gm/map-events.ts");
  const { MapOverlay } = await import("../src/gm/MapOverlay.tsx");
  const { useTranslation } = await import("react-i18next");
  const Active = () => {
    // Its name changes with the language, so it registers again.
    const name = useTranslation().t("gm.keys.escape");
    useShortcuts([{ keys: ["Escape"], name: `Tool: ${name}`, run: probe.toolKey }]);
    useMapEvents({ onClick: probe.click, onDrag: probe.drag, onPointerMove: probe.pointer });
    useMapCursor("crosshair");
    return <MapOverlay shapes={probeShapes} />;
  };
  const Content = () => {
    const name = useTranslation().t("gm.keys.escape");
    useShortcuts([{ keys: ["Escape", "X"], name: `Panel: ${name}`, run: probe.panelKey }]);
    return null;
  };
  const tool: GmTool = { id: "probe", kind: "mode", order: 99, name: () => "Probe", icon: null, keys: ["Q"], Active }; // prettier-ignore
  const panel: GmPanel = { id: "probe", order: 99, name: () => "Probe panel", Content };
  return { ...actual, TOOLS: [...actual.TOOLS, tool], PANELS: [...actual.PANELS, panel] };
});

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

/** Instead of the graphics, which need a browser. */
function createFakeView() {
  return {
    canvas: document.createElement("canvas"),
    update: vi.fn<MapView["update"]>(),
    fit: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    panBy: vi.fn(),
    centerOn: vi.fn(),
    holdPan: vi.fn(),
    cancelDrag: vi.fn(() => false),
    draw: vi.fn<MapView["draw"]>(),
    setCursor: vi.fn<MapView["setCursor"]>(),
    retryImages: vi.fn(),
    markTokens: vi.fn<MapView["markTokens"]>(),
    camera: { center: [0, 0], scale: 2 },
    toClient: ([x, y]: Point): Point => [x * 2 + 10, y * 2 + 20],
    visibleRect: { x: 0, y: 0, width: 1e6, height: 1e6 },
    dispose: vi.fn(),
  };
}

let views: ReturnType<typeof createFakeView>[] = [];
let options: MapViewOptions | undefined;

beforeEach(() => {
  views = [];
  vi.clearAllMocks();
  vi.mocked(createMapView).mockImplementation((_, given) => {
    const view = createFakeView();
    views.push(view);
    options = given;
    return Promise.resolve(view as unknown as MapView);
  });
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

async function start(
  hash: string,
  change: (data: MemoryData) => void = () => {},
  language: Language = "en",
) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data);
  window.history.replaceState(null, "", `/${hash}`);
  saveLanguage(language);
  const i18n = createI18n(language);
  syncDocument(i18n);
  const page = render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App backend={backend} />
      </I18nextProvider>
    </StrictMode>,
  );
  return { backend, data, page, user: userEvent.setup() };
}

const signedOut = (data: MemoryData) => void delete data.currentUserId;
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

const lastView = () => {
  const view = views.at(-1);
  if (!view) throw new Error("There is no view");
  return view;
};
const shownToken = (id: string) => {
  const token = lastView().update.mock.lastCall?.[0].tokens.find((other) => other.id === id);
  if (!token) throw new Error(`There is no token ${id}`);
  return token;
};

async function openTable(change?: (data: MemoryData) => void, language?: Language) {
  const started = await start("#/campaigns/sample", change, language);
  await heading("The sunken road");
  await waitFor(() => expect(lastView().update).toHaveBeenCalled());
  return started;
}

test("without a login a campaign leads to the login, then comes back", async () => {
  const { user } = await start("#/campaigns/sample", signedOut);
  await heading("Log in");
  expect(window.location.hash).toBe("#/login?next=%2Fcampaigns%2Fsample");
  await user.type(screen.getByLabelText("Name"), "admin");
  await user.type(screen.getByLabelText("Password"), "wrong{Enter}");
  expect(await screen.findByText("Wrong name or password.")).toBeTruthy();
  await user.type(screen.getByLabelText("Password"), "sample-password{Enter}");
  const title = await heading("The sunken road");
  expect(window.location.hash).toBe("#/campaigns/sample");
  expect(document.title).toBe("The sunken road – Lucerna");
  expect(document.activeElement).toBe(title);
});

test("a logout does not come back, and a login that expires does", async () => {
  const { user, backend } = await openTable();
  act(() => backend.endSession());
  await heading("Log in");
  expect(window.location.hash).toContain("next=");
  await user.type(screen.getByLabelText("Name"), "admin");
  await user.type(screen.getByLabelText("Password"), "sample-password{Enter}");
  await heading("The sunken road");

  await user.click(screen.getByRole("button", { name: "Account of admin" }));
  await user.click(screen.getByRole("menuitem", { name: "Log out" }));
  await heading("Log in");
  expect(window.location.hash).toBe("#/login");
});

test("the first start leads to the setup from any address", async () => {
  const { user } = await start("#/campaigns/sample", (data) => {
    data.users = [];
    data.tables = [];
    signedOut(data);
  });
  await heading("First start");
  expect(window.location.hash).toBe("#/setup");
  await user.type(screen.getByLabelText("Setup code"), "sample-setup-code");
  await user.type(screen.getByLabelText("Name"), "Ada");
  await user.type(screen.getByLabelText("Password"), "short{Enter}");
  expect(await screen.findByText("Too short: at least 12 characters are needed.")).toBeTruthy();
  await user.type(screen.getByLabelText("Password"), " no more, long enough{Enter}");
  await heading("Campaigns");
  expect(await screen.findByText("There are no campaigns yet")).toBeTruthy();
});

test("the list links each campaign, and the account changes the language", async () => {
  const { user, data } = await start("");
  const link = await screen.findByRole("link", { name: "The sunken road" });
  expect(link.getAttribute("href")).toBe("#/campaigns/sample");
  await user.click(screen.getByRole("button", { name: "Account of admin" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Italiano" }));
  await heading("Campagne");
  expect(document.title).toBe("Campagne – Lucerna");
  await waitFor(() => expect(data.users[0]?.language).toBe("it"));
});

test("unknown addresses and campaigns say so", async () => {
  await start("#/nowhere", undefined, "it");
  await heading("Pagina non trovata");
  act(() => {
    window.location.hash = "#/campaigns/other";
  });
  await heading("Impossibile aprire questa campagna");
  expect(screen.getByText(/^Elemento non trovato: campagna\. /)).toBeTruthy();
});

test("a server that does not answer can be tried again", async () => {
  const { backend, user } = await openTable();
  cleanup();
  backend.setOnline(false);
  render(
    <I18nextProvider i18n={createI18n("en")}>
      <App backend={backend} />
    </I18nextProvider>,
  );
  await heading("Lucerna does not answer");
  backend.setOnline(true);
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await heading("The sunken road");
});

test("a token is selected in the panel and moved with the arrow keys", async () => {
  const { user } = await openTable();
  const [x, y] = shownToken("mira-token").position;
  await user.click(screen.getByRole("button", { name: "Mira" }));
  await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowUp}");
  expect(shownToken("mira-token")).toMatchObject({ position: [x - 140, y - 70], isSelected: true });
  await user.keyboard("{ArrowUp>40/}");
  expect(await screen.findByText(/^Mira: column \d+, row 1$/)).toBeTruthy();
  await user.keyboard("{Escape}{ArrowLeft}");
  expect(shownToken("mira-token").isSelected).toBe(false);
  expect(lastView().panBy).toHaveBeenCalledExactlyOnceWith(-80, 0);
});

test("the steps of two windows that cross all count", async () => {
  const { backend, user } = await openTable();
  const [x, y] = shownToken("mira-token").position;
  await user.click(screen.getByRole("button", { name: "Mira" }));
  const other = backend.openGmTable("sample");
  const leave = other.subscribe(() => {});
  await act(() => Promise.resolve());
  const { sceneId = "" } = other.getSnapshot().content?.session ?? {};
  await act(async () => {
    // The first to be done, before this window sees it.
    const answer = other.send({ type: "step_tokens", sceneId, tokenIds: ["mira-token"], columns: 0, rows: -1 }); // prettier-ignore
    for (let i = 0; i < 2; i++) fireEvent.keyDown(document.activeElement ?? document.body, { key: "ArrowLeft" }); // prettier-ignore
    await answer;
  });
  await waitFor(() => expect(shownToken("mira-token").position).toEqual([x - 140, y - 70]));
  const { content } = other.getSnapshot();
  expect(content?.tokens.find(({ id }) => id === "mira-token")?.position).toEqual([x - 140, y - 70]); // prettier-ignore
  leave();
});

test("a move that is refused is rejected, taken back and explained", async () => {
  const { backend } = await openTable();
  const { position } = shownToken("mira-token");
  const move = { id: "mira-token", position: [105, 105] } as const;
  await act(async () => {
    await options?.onTokensMove?.([move]);
  });
  expect(shownToken("mira-token").position).toEqual([105, 105]);
  act(() => backend.setOnline(false));
  expect(screen.getByText("Connection lost, trying again…")).toBeTruthy();
  await act(async () => {
    await expect(options?.onTokensMove?.([{ ...move, position }])).rejects.toThrow();
  });
  expect(shownToken("mira-token").position).toEqual([105, 105]);
  expect(screen.getByRole("alert").textContent).toContain("does not answer");
  act(() => backend.setOnline(true));
  expect(screen.getByText("Connected")).toBeTruthy();
});

test("the tools work from their buttons and keys", async () => {
  const { user } = await openTable();
  const view = lastView();
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  await user.keyboard("=-0");
  expect(view.zoomIn).toHaveBeenCalledTimes(2);
  expect(view.zoomOut).toHaveBeenCalledOnce();
  expect(view.fit).toHaveBeenCalledOnce();
  await user.keyboard("m");
  expect(screen.getByRole("button", { name: "Move the map", pressed: true })).toBeTruthy();
  expect(view.holdPan).toHaveBeenLastCalledWith(true);
  await user.keyboard("v");
  expect(view.holdPan).toHaveBeenLastCalledWith(false);
});

test("the keys do nothing while typing, in a dialog or with a modifier", async () => {
  const { user } = await openTable();
  const input = document.body.appendChild(document.createElement("input"));
  input.focus();
  await user.keyboard("0{ArrowLeft}");
  input.remove();
  const dialog = document.body.appendChild(document.createElement("dialog"));
  dialog.setAttribute("open", "");
  await user.keyboard("0");
  dialog.remove();
  await user.keyboard("{Control>}0{/Control}");
  expect(lastView().fit).not.toHaveBeenCalled();
  expect(lastView().panBy).not.toHaveBeenCalled();
});

test("the panel closes without losing the focus, and lists the keys", async () => {
  const { user } = await openTable(undefined, "it");
  await user.click(screen.getByRole("tab", { name: "Scorciatoie" }));
  expect(screen.getByText("Mappa intera")).toBeTruthy();
  screen.getByRole("tabpanel").focus();
  await user.keyboard("p");
  const button = screen.getByRole("button", { name: "Pannello laterale" });
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
  await user.keyboard("{Enter}");
  expect(screen.getByRole("complementary")).toBeTruthy();
});

test("the players' screen needs no login, has no controls and no hidden token", async () => {
  const { backend, page } = await start(`#/players/${SAMPLE_PLAYERS_KEY}`, signedOut);
  await waitFor(() => expect(lastView().update).toHaveBeenCalled());
  const ids = lastView().update.mock.lastCall?.[0].tokens.map(({ id }) => id);
  expect(ids).toContain("mira-token");
  expect(ids).not.toContain("shade-token");
  expect(options?.isInteractive).toBe(false);
  for (const role of ["button", "link"]) expect(screen.queryByRole(role)).toBeNull();
  expect(backend).toBeTruthy();
  page.unmount();
  for (const { dispose } of views) expect(dispose).toHaveBeenCalledOnce();
});

test("a link that was revoked says so", async () => {
  await start("#/players/old", signedOut);
  await heading("This screen cannot be opened");
  expect(screen.getByText(/no longer valid/)).toBeTruthy();
});

const pointerAt = (tokenId: string | null, position: Point = [35, 35]): MapPointerEvent => ({
  tokenId,
  position,
  square: { column: 0, row: 0 },
  source: new MouseEvent("click", { clientX: 30, clientY: 40 }),
});
const isSelected = () => shownToken("mira-token").isSelected;

test("a key goes to the active tool, then to the panel, then to the page", async () => {
  const { user } = await openTable();
  await user.click(screen.getByRole("button", { name: "Mira" }));
  await user.click(screen.getByRole("tab", { name: "Probe panel" }));
  screen.getByRole("tabpanel").focus();
  await user.keyboard("{Escape}");
  expect(probe.panelKey).toHaveBeenCalledTimes(1);

  await user.keyboard("q{Escape}");
  expect(probe.toolKey).toHaveBeenCalledTimes(1);

  // Everything registers again, the page last.
  await user.click(screen.getByRole("button", { name: "Account of admin" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Italiano" }));
  await user.keyboard("{Escape}");
  expect(probe.toolKey).toHaveBeenCalledTimes(2);
  // The panel again, after the tool.
  await user.keyboard("pp{Escape}");
  expect(probe.toolKey).toHaveBeenCalledTimes(3);
  await user.keyboard("v{Escape}");
  expect(probe.panelKey).toHaveBeenCalledTimes(2);
  expect(isSelected()).toBe(true);
  await user.keyboard("p{Escape}");
  expect(isSelected()).toBe(false);
});

test("a key that the tool took is listed once, with the name of the tool", async () => {
  const { user } = await openTable();
  await user.keyboard("q");
  await user.click(screen.getByRole("tab", { name: "Shortcuts" }));
  expect(screen.getAllByText(/Cancel or deselect/).map((item) => item.textContent)).toEqual([
    "Tool: Cancel or deselect",
  ]);
});

test("the active tool takes the clicks on the map, or leaves them to the selection", async () => {
  const { user } = await openTable();
  await user.keyboard("q");
  expect(shownToken("mira-token").isDraggable).toBe(false);
  const event = pointerAt("mira-token", [70, 105]);
  act(() => options?.onClick?.(event));
  expect(probe.click).toHaveBeenCalledExactlyOnceWith(event);
  expect(isSelected()).toBe(false);
  probe.click.mockReturnValueOnce(false);
  act(() => options?.onClick?.(event));
  expect(isSelected()).toBe(true);
  await user.keyboard("v");
  expect(shownToken("mira-token").isDraggable).toBe(true);
  act(() => options?.onClick?.(pointerAt(null)));
  expect(probe.click).toHaveBeenCalledTimes(2);
  expect(isSelected()).toBe(false);
});

test("what a tool draws and its cursor go away with it", async () => {
  const { user } = await openTable();
  const { draw, setCursor } = lastView();
  await user.keyboard("q");
  expect(draw).toHaveBeenLastCalledWith(expect.any(String), probeShapes, "below");
  expect(setCursor).toHaveBeenLastCalledWith("crosshair");
  await user.keyboard("v");
  const owner = draw.mock.calls.find(([, shapes]) => shapes === probeShapes)?.[0];
  expect(draw).toHaveBeenLastCalledWith(owner, []);
  expect(setCursor).toHaveBeenLastCalledWith(null);
});

const dragOf = (phase: MapDragEvent["phase"]): MapDragEvent => ({
  phase,
  start: [1, 2],
  position: [3, 4],
  pointerType: "mouse",
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
});
const dragPhases = () => probe.drag.mock.calls.map(([{ phase }]) => phase);

test("the active tool has the whole drag, and without one it is for the map", async () => {
  const { user } = await openTable();
  expect(options?.onDrag?.(dragOf("start"))).toBe(false);
  await user.keyboard("q");
  probe.drag.mockReturnValueOnce(false);
  expect(options?.onDrag?.(dragOf("start"))).toBe(false);
  probe.drag.mockClear();
  for (const phase of ["start", "move", "end"] as const) {
    expect(options?.onDrag?.(dragOf(phase))).toBe(true);
  }
  expect(dragPhases()).toEqual(["start", "move", "end"]);
  options?.onPointerMove?.(null);
  expect(probe.pointer).toHaveBeenCalledExactlyOnceWith(null);
});

test("another tool during a drag cancels it, and the old tool is told once", async () => {
  const { user } = await openTable();
  const view = lastView();
  await user.keyboard("q");
  options?.onDrag?.(dragOf("start"));
  view.cancelDrag.mockImplementationOnce(() => {
    options?.onDrag?.(dragOf("cancelled"));
    return true;
  });
  await user.keyboard("v");
  expect(dragPhases()).toEqual(["start", "cancelled"]);
  await user.keyboard("q");
  await user.keyboard("v");
  expect(view.cancelDrag).toHaveBeenCalledOnce();
});

test("the images that failed are tried again when the connection returns", async () => {
  const { backend } = await openTable();
  const { retryImages } = lastView();
  retryImages.mockClear();
  act(() => backend.setOnline(false));
  expect(retryImages).not.toHaveBeenCalled();
  act(() => backend.setOnline(true));
  expect(retryImages).toHaveBeenCalledOnce();
});

test("the message about the image goes away when it loads", async () => {
  await openTable();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  act(() => options?.onImageError?.(new Error("HTTP 503")));
  log.mockRestore();
  expect(screen.getByText("The image of the map cannot be loaded.")).toBeTruthy();
  act(() => options?.onImageShown?.());
  expect(screen.queryByText("The image of the map cannot be loaded.")).toBeNull();
});

test("the held space bar moves the map with any tool, but still presses a button", async () => {
  const { user } = await openTable();
  const { holdPan } = lastView();
  await user.keyboard("q");
  screen.getByRole("group", { name: "Map" }).focus();
  await user.keyboard("[Space>]");
  expect(holdPan.mock.calls).toEqual([[true, "space"]]);
  await user.keyboard("[/Space]");
  expect(holdPan).toHaveBeenLastCalledWith(false, "space");
  await user.keyboard("[Space>]");
  act(() => void window.dispatchEvent(new Event("blur")));
  expect(holdPan).toHaveBeenLastCalledWith(false, "space");
  await user.keyboard("[/Space]");
  holdPan.mockClear();
  const button = screen.getByRole("button", { name: "Side panel" });
  button.focus();
  await user.keyboard("[Space]");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(holdPan).not.toHaveBeenCalled();
  // The pointer is on the map after a click on the button, which kept the focus.
  lastView().canvas.dispatchEvent(new PointerEvent("pointermove"));
  await user.keyboard("[Space]");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(holdPan).toHaveBeenCalledTimes(2);
});

test("the menu of a token opens from the map, the list and the keyboard", async () => {
  const { user } = await openTable();
  act(() => options?.onContextMenu?.(pointerAt(null)));
  expect(screen.queryByRole("menu")).toBeNull();
  act(() => options?.onContextMenu?.(pointerAt("mira-token")));
  const menu = screen.getByRole("menu", { name: "Menu of Mira" });
  expect(menu.style.left).toBe("30px");
  await user.click(within(menu).getByRole("menuitem", { name: "Show in the middle" }));
  expect(lastView().centerOn.mock.lastCall?.[0]).toEqual(shownToken("mira-token").position);
  expect(screen.queryByRole("menu")).toBeNull();

  await user.keyboard("t{Escape}");
  expect(isSelected()).toBe(true);
  await user.pointer({
    keys: "[MouseRight]",
    target: screen.getByRole("button", { name: "Ogre" }),
  });
  expect(screen.getByRole("menu", { name: "Menu of Ogre" })).toBeTruthy();
});

test("a double click or Enter runs the main action of a token", async () => {
  const { user } = await openTable();
  const { centerOn } = lastView();
  act(() => options?.onDoubleClick?.(pointerAt("mira-token")));
  expect(centerOn).toHaveBeenCalledTimes(1);
  act(() => options?.onClick?.(pointerAt("mira-token")));
  screen.getByRole("group", { name: "Map" }).focus();
  await user.keyboard("{Enter}");
  expect(centerOn).toHaveBeenCalledTimes(2);
  // A button keeps its own Enter.
  screen.getByRole("button", { name: "Mira" }).focus();
  await user.keyboard("{Enter}");
  expect(centerOn).toHaveBeenCalledTimes(2);
  expect(isSelected()).toBe(false);
});

test("the players' screen does not keep the notifications of the GM", async () => {
  const { backend } = await openTable();
  act(() => backend.setOnline(false));
  await act(async () => {
    await options?.onTokensMove?.([{ id: "mira-token", position: [1, 1] }])?.catch(() => {});
  });
  expect(screen.getByRole("alert").textContent).toContain("does not answer");
  act(() => backend.setOnline(true));
  act(() => {
    window.location.hash = `#/players/${SAMPLE_PLAYERS_KEY}`;
  });
  await waitFor(() => expect(options?.isInteractive).toBe(false));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByText(/does not answer/)).toBeNull();
});

test("without a code in the configuration the setup says so", async () => {
  const { data, user } = await start("", (data) => {
    data.users = [];
    delete data.setupCode;
    signedOut(data);
  });
  await heading("First start");
  expect(await screen.findByText(/^To create the administrator/)).toBeTruthy();
  expect(screen.getByText(/LUCERNA_SETUP_CODE=\$/)).toBeTruthy();
  expect(screen.queryByLabelText("Name")).toBeNull();
  data.setupCode = "sample-setup-code";
  await user.click(screen.getByRole("button", { name: "Check again" }));
  expect(await screen.findByLabelText("Name")).toBeTruthy();
});

test("the GM turns the light of the map off and on, for this window", async () => {
  const { user } = await openTable((data) => {
    for (const { scenes } of data.tables) for (const scene of scenes) scene.ambientLight = "night";
  });
  const shownLight = () => lastView().update.mock.lastCall?.[0].light;
  expect(shownLight()).toMatchObject({ outdoors: "darkness" });
  expect(shownLight()?.lights).toHaveLength(10);
  const before = shownLight();

  await user.keyboard("i");
  expect(shownLight()).toBeNull();
  expect(screen.getByText("The light is not shown on the map")).toBeDefined();
  expect(sessionStorage.getItem("lucerna.light")).toBe("off");

  await user.click(screen.getByRole("button", { name: "Show or hide the light" }));
  expect(shownLight()).toBe(before);
  expect(sessionStorage.getItem("lucerna.light")).toBeNull();
});
