// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { Language, Scene } from "@lucerna/schema";
import { provisionalGrid } from "@lucerna/table";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { toPlayersMapModel } from "../src/map/map-model.ts";
import { createMapView, type MapDragEvent, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts"; // prettier-ignore

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
vi.mock("../src/gm/tools/scale/search.ts", () => ({ searchGrid: () => new Promise(() => {}) }));
const SEEN_BY_GM = { x: 100, y: 200, width: 700, height: 350 };
const view = {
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
  setCursor: vi.fn(),
  retryImages: vi.fn(),
  markTokens: vi.fn<MapView["markTokens"]>(),
  camera: { center: [0, 0], scale: 0.5 },
  toClient: (point: Point) => point,
  visibleRect: SEEN_BY_GM,
  dispose: vi.fn(),
};
let options: MapViewOptions | undefined;

// jsdom does not have these.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
beforeEach(() => {
  vi.clearAllMocks();
  view.visibleRect = SEEN_BY_GM;
  vi.mocked(createMapView).mockImplementation((_, given) => {
    options = given;
    return Promise.resolve(view as unknown as MapView);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

const addScene = (data: MemoryData, name: string, fields: Partial<Scene> = {}) => {
  data.tables = data.tables.map((table) => {
    const [first] = table.scenes;
    if (!first) return table;
    const scene = { ...first, walls: [], openings: [], id: name.toLowerCase(), name, order: 1, ...fields }; // prettier-ignore
    return { ...table, scenes: [...table.scenes, scene] };
  });
};
const showNothing = (data: MemoryData) => {
  data.tables = data.tables.map((table) => {
    const next = { ...table, session: { ...table.session } };
    delete next.scene;
    delete next.session.sceneId;
    return next;
  });
};

async function openTable(
  change: (data: MemoryData) => void = () => {},
  { hash = "#/campaigns/sample", language = "en" }: { hash?: string; language?: Language } = {},
) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data);
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
  window.history.replaceState(null, "", `/${hash}`);
  saveLanguage(language);
  const i18n = createI18n(language);
  syncDocument(i18n);
  render(
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <App backend={backend} />
      </I18nextProvider>
    </StrictMode>,
  );
  await screen.findByRole("heading", { level: 1, name: "The sunken road" });
  const table = () => {
    const [found] = data.tables;
    if (!found) throw new Error("There is no table");
    return found;
  };
  const hidden = () =>
    table()
      .tokens.filter((token) => token.hidden)
      .map(({ id }) => id.replace("-token", ""));
  const seen = () => {
    const content = players.getSnapshot().content;
    if (content?.stage !== "table") throw new Error("There is no table");
    return content;
  };
  return { backend, data, table, hidden, seen, user: userEvent.setup() };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const tab = (name: string) => screen.getByRole("tab", { name });
const selectedIds = () =>
  view.update.mock.lastCall?.[0].tokens.filter((token) => token.isSelected).map(({ id }) => id);
const click = (tokenId: string | null, shiftKey = false) =>
  act(
    () =>
    options?.onClick?.({ tokenId, position: [0, 0], square: null, source: new MouseEvent("click", { shiftKey }) }), // prettier-ignore
  );
const drag = (
  from: Point,
  to: Point,
  { shiftKey = false, last = "end" }: { shiftKey?: boolean; last?: "end" | "cancelled" } = {},
) => {
  // prettier-ignore
  const send = (phase: MapDragEvent["phase"], position: Point) => {
    let isTaken: boolean | void = false;
    act(() => {
      isTaken = options?.onDrag?.({ phase, start: from, position, pointerType: "mouse", shiftKey, altKey: false, ctrlKey: false }); // prettier-ignore
    });
    return isTaken;
  };
  if (!send("start", from)) return false;
  send("move", to);
  send(last, to);
  return true;
};

test("another scene is prepared, then shown with one click or one key", async () => {
  const { user, table, seen } = await openTable((data) => addScene(data, "Crypt"));
  expect(screen.getByText("The players see this scene")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Show this scene" })).toBeNull();
  await user.click(tab("Scenes"));
  await user.click(button("Crypt"));
  expect(screen.getByText("Only you see this scene")).toBeTruthy();
  expect(button("Scene of the players: The old house")).toBeTruthy();
  expect(seen().scene?.image.fileId).toBe("sample-map");
  await user.click(button("Show this scene"));
  await waitFor(() => expect(table().session.sceneId).toBe("crypt"));
  expect(screen.getByText("The players see this scene")).toBeTruthy();
  expect(button("Scene of the players: Crypt")).toBeTruthy();

  // Two clicks from the bar. The GM was with the players, and follows them.
  await user.click(button("Scene of the players: Crypt"));
  await user.click(screen.getByRole("menuitemradio", { name: "The old house" }));
  await waitFor(() => expect(table().session.sceneId).toBe("sample-scene"));
  await waitFor(() => expect(window.location.hash).toContain("/scenes/sample-scene"));

  // From the list, and a key for the one on the map.
  await user.click(button("Show Crypt to the players"));
  await waitFor(() => expect(table().session.sceneId).toBe("crypt"));
  await waitFor(() => expect(window.location.hash).toContain("/scenes/crypt"));
  await user.click(button(/^The old house/));
  await user.keyboard("s");
  await waitFor(() => expect(table().session.sceneId).toBe("sample-scene"));
});

test("a GM who prepares a scene stays there when the players go to another", async () => {
  const { user, table } = await openTable((data) => {
    showNothing(data);
    addScene(data, "Crypt");
  });
  expect(screen.getByText("Nothing yet")).toBeTruthy();
  expect(screen.getByText("Only you see this scene")).toBeTruthy();
  await user.click(button("Scene of the players: Nothing yet"));
  await user.click(screen.getByRole("menuitemradio", { name: "Crypt" }));
  await waitFor(() => expect(table().session.sceneId).toBe("crypt"));
  expect(window.location.hash).toContain("/scenes/sample-scene");
  expect(screen.getByText("Only you see this scene")).toBeTruthy();
});

test("a scene without a grid is shown only after a question, and its grid is never drawn", async () => {
  const { user, table, seen } = await openTable((data) =>
    addScene(data, "Crypt", {
      grid: provisionalGrid(data.tables[0]?.scenes[0]?.image ?? { width: 1, height: 1 }),
    }),
  );
  await user.click(tab("Scenes"));
  await user.click(button("Show Crypt to the players"));
  const question = () => within(screen.getByRole("alertdialog", { name: "Show Crypt without a grid?" })); // prettier-ignore
  await user.click(question().getByRole("button", { name: "Cancel" }));
  expect(table().session.sceneId).toBe("sample-scene");

  await user.click(button("Show Crypt to the players"));
  await user.click(question().getByRole("button", { name: "Set the grid first" }));
  expect(await screen.findByRole("heading", { name: "Scale and grid" })).toBeTruthy();
  expect(window.location.hash).toContain("/scenes/crypt");
  expect(table().session.sceneId).toBe("sample-scene");
  expect(toPlayersMapModel(seen(), () => "map")?.grid.isShown).toBe(true);

  await user.click(button("Show this scene"));
  await user.click(question().getByRole("button", { name: "Show anyway" }));
  await waitFor(() => expect(table().session.sceneId).toBe("crypt"));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(toPlayersMapModel(seen(), () => "map")?.grid.isShown).toBe(false);
});

test("the players see the area that is drawn, what the GM sees, or the whole map", async () => {
  const { user, seen } = await openTable();
  await user.keyboard("f");
  expect(screen.getByText("Drag over the area that the players must see.")).toBeTruthy();
  // Cancelled, too small, then right, up to the border of the map.
  drag([100, 100], [500, 400], { last: "cancelled" });
  drag([100, 100], [105, 400]);
  expect(seen().scene?.framing).toBeUndefined();
  drag([500, 400], [-50, 100]);
  await waitFor(() =>
    expect(seen().scene?.framing).toEqual({ x: 0, y: 100, width: 500, height: 300 }),
  );
  expect(screen.queryByText("Drag over the area that the players must see.")).toBeNull();
  expect(screen.getByText("The players see an area of this scene")).toBeTruthy();
  expect(view.draw.mock.lastCall?.[1]).toContainEqual(
    expect.objectContaining({ kind: "rect", rect: { x: 0, y: 100, width: 500, height: 300 } }),
  );

  // The view of the GM says nothing to the players.
  const before = seen();
  await user.keyboard("+-0{ArrowLeft}");
  act(() => options?.onCameraChange?.({ center: [5, 5], scale: 3 }));
  expect(seen()).toBe(before);

  // On this button, Enter would press it again.
  button("Whole map").focus();
  await user.keyboard("f{Enter}");
  await waitFor(() => expect(seen().scene?.framing).toEqual(SEEN_BY_GM));
  await user.keyboard("w");
  await waitFor(() => expect(seen().scene?.framing).toBeUndefined());
  expect(screen.getByText("The players see this scene")).toBeTruthy();

  await user.click(tab("Players"));
  await user.click(button("Frame what I see"));
  await waitFor(() => expect(seen().scene?.framing).toEqual(SEEN_BY_GM));
  // All of the map is not an area.
  view.visibleRect = { x: 0, y: 0, width: 1e5, height: 1e5 };
  await user.click(button("Frame what I see"));
  await waitFor(() => expect(seen().scene?.framing).toBeUndefined());
});

test("an area cannot be taken from a scene that the players do not see", async () => {
  const { user, seen } = await openTable((data) => addScene(data, "Crypt"), {
    hash: "#/campaigns/sample/scenes/crypt",
  });
  await user.keyboard("f");
  expect(screen.getByText("The players see The old house, not this scene.")).toBeTruthy();
  expect(drag([100, 100], [500, 400])).toBe(false);
  await user.keyboard("{Enter}{Escape}");
  expect(seen().scene?.framing).toBeUndefined();
  await user.click(tab("Players"));
  expect(screen.queryByRole("button", { name: "Frame what I see" })).toBeNull();
  await user.click(button("Go to The old house"));
  expect(button("Frame what I see")).toBeTruthy();
});

test("the link is created, copied, opened in a window, replaced and revoked", async () => {
  const { user, data } = await openTable((given) => given.playersKeys?.clear());
  const key = () => [...(data.playersKeys?.keys() ?? [])][0];
  await user.click(tab("Players"));
  expect(await screen.findByText(/^There is no link yet/)).toBeTruthy();
  await user.click(button("Create the link"));
  const open = await screen.findByRole("link", { name: "Open the screen" });
  const first = key();
  expect(open.getAttribute("href")).toBe(`${window.location.origin}/#/players/${first}`);
  expect(screen.getByText(/^Whoever has this link sees/)).toBeTruthy();

  const openWindow = vi.spyOn(window, "open").mockReturnValue(null);
  await user.click(open);
  expect(openWindow).toHaveBeenCalledWith(open.getAttribute("href"), "_blank", expect.stringContaining("popup,noreferrer")); // prettier-ignore
  await user.click(button("Copy the link"));
  expect(await screen.findByText("Link copied.")).toBeTruthy();
  expect(await navigator.clipboard.readText()).toBe(open.getAttribute("href"));

  await user.click(button("Replace…"));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancel" }));
  expect(key()).toBe(first);
  await user.click(button("Replace…"));
  await user.click(button("Replace the link"));
  await waitFor(() => expect(key()).not.toBe(first));
  await waitFor(() => expect(open.getAttribute("href")).toContain(`#/players/${key()}`));
  await user.click(button("Revoke…"));
  await user.click(button("Revoke the link"));
  expect(await screen.findByText(/^There is no link yet/)).toBeTruthy();
  expect(key()).toBeUndefined();
});

test("a link that another window has just created is used, not replaced", async () => {
  const { user, data, backend } = await openTable((given) => given.playersKeys?.clear());
  await user.click(tab("Players"));
  await screen.findByText(/^There is no link yet/);
  await backend.requests.createPlayersLink("sample");
  const before = [...(data.playersKeys?.keys() ?? [])];
  await user.click(button("Create the link"));
  await screen.findByRole("link", { name: "Open the screen" });
  expect([...(data.playersKeys?.keys() ?? [])]).toEqual(before);
});

test("without the clipboard of the browser the link is copied in the old way, or selected", async () => {
  const { user } = await openTable();
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("Not secure"));
  const copy = vi.fn(() => true);
  document.execCommand = copy;
  await user.click(tab("Players"));
  await user.click(await screen.findByRole("button", { name: "Copy the link" }));
  expect(await screen.findByText("Link copied.")).toBeTruthy();
  copy.mockReturnValue(false);
  await user.click(button("Copy the link"));
  expect(await screen.findByText(/^The browser did not copy it/)).toBeTruthy();
  const field = screen.getByLabelText<HTMLInputElement>("Link");
  expect(document.activeElement).toBe(field);
  expect(field.selectionEnd).toBe(field.value.length);
  Reflect.deleteProperty(document, "execCommand");
});

test("the language of the players' screen is not the one of the GM", async () => {
  const { user, seen } = await openTable();
  await user.click(tab("Players"));
  await user.selectOptions(screen.getByLabelText("Language of the players' screen"), "Italiano");
  await waitFor(() => expect(seen().language).toBe("it"));
  expect(tab("Players")).toBeTruthy();
});

test("several tokens are chosen with Shift, hidden, shown, moved and removed together", async () => {
  const { user, table, hidden, seen } = await openTable();
  click("mira-token");
  click("ogre-token", true);
  // The panel too, from the keyboard as well.
  fireEvent.click(button("Shade"), { shiftKey: true });
  expect(selectedIds()).toEqual(["mira-token", "ogre-token", "shade-token"]);
  expect(screen.getByText("3 tokens selected")).toBeTruthy();
  expect(screen.getByText("1 hidden from the players")).toBeTruthy();
  for (const name of ["Mira", "Ogre", "Shade"]) {
    expect(button(name).getAttribute("aria-pressed")).toBe("true");
  }
  click("ogre-token", true);
  expect(selectedIds()).toEqual(["mira-token", "shade-token"]);
  click("ogre-token", true);
  click(null, true);
  expect(selectedIds()).toHaveLength(3);

  await user.keyboard("h");
  await waitFor(() => expect(hidden().toSorted()).toEqual(["mira", "ogre", "shade"]));
  expect(JSON.stringify(seen())).not.toMatch(/Mira|Ogre|Shade/);
  await user.keyboard("t");
  const menu = within(screen.getByRole("menu", { name: "3 tokens selected" }));
  expect(menu.queryByRole("menuitem", { name: /^Hide/ })).toBeNull();
  await user.click(menu.getByRole("menuitem", { name: "Show 3 to the players" }));
  await waitFor(() => expect(hidden()).toEqual([]));

  const before = new Map(table().tokens.map(({ id, position }) => [id, position]));
  const size = table().scene?.grid.size ?? 0;
  await user.keyboard("{ArrowDown}");
  await waitFor(() => {
    for (const { id, position } of table().tokens) {
      const [x = 0, y = 0] = before.get(id) ?? [];
      const isMoved = ["mira-token", "ogre-token", "shade-token"].includes(id);
      expect(position).toEqual([x, isMoved ? y + size : y]);
    }
  });
  // A dragged group stays selected. Another token is taken alone.
  const moveTo = (ids: string[]) =>
    act(async () => {
      await options?.onTokensMove?.(ids.map((id, i) => ({ id, position: [700, 105 + i * 70] })));
    });
  await moveTo(["mira-token", "ogre-token", "shade-token"]);
  expect(selectedIds()).toHaveLength(3);

  await user.keyboard("{Delete}");
  await waitFor(() => expect(table().tokens).toHaveLength(2));
  await user.click(button("Put back"));
  await waitFor(() => expect(table().tokens).toHaveLength(5));
  click("mira-token");
  await moveTo(["tobin-token"]);
  expect(selectedIds()).toEqual(["tobin-token"]);
});

test("a rectangle with Shift and a key select the tokens there, and Escape none", async () => {
  const { user, table } = await openTable();
  const size = table().scene?.grid.size ?? 0;
  const [x = 0, y = 0] = table().tokens.find(({ id }) => id === "mira-token")?.position ?? [];
  const from: Point = [x - size * 0.9, y - size * 0.9];
  const around: Point = [x + size * 0.4, y + size * 0.4];
  expect(drag(from, around)).toBe(false);
  // On a token, Shift is for a free place.
  expect(drag([x, y], around, { shiftKey: true })).toBe(false);
  drag(from, around, { shiftKey: true, last: "cancelled" });
  expect(selectedIds()).toEqual([]);
  expect(drag(from, around, { shiftKey: true })).toBe(true);
  expect(selectedIds()).toContain("mira-token");
  await user.keyboard("{Escape}");
  expect(selectedIds()).toEqual([]);

  view.visibleRect = { x: 0, y: 0, width: 1e5, height: 1e5 };
  await user.keyboard("l");
  expect(selectedIds()).toHaveLength(5);
  view.visibleRect = { x: -5, y: -5, width: 1, height: 1 };
  await user.click(button("Select the tokens in view"));
  expect(selectedIds()).toEqual([]);
});

test("the list has every key once, and the keys work from a tab", async () => {
  const { user } = await openTable(undefined, { language: "it" });
  await user.click(tab("Scorciatoie"));
  const keys = [...document.querySelectorAll("kbd")].map((key) => key.textContent);
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of ["S", "F", "W", "L", "H", "G", "Invio", "Canc", "Esc"]) expect(keys).toContain(key); // prettier-ignore
  expect(screen.getByText("Spazio + trascina")).toBeTruthy();
  // The focus is still on the tab, which keeps only its own keys.
  await user.keyboard("0");
  expect(view.fit).toHaveBeenCalledOnce();
  await user.keyboard("{ArrowLeft}");
  expect(view.panBy).not.toHaveBeenCalled();
});

test("each empty place says what to do next", async () => {
  const { user } = await openTable((data) => {
    showNothing(data);
    data.tables = data.tables.map((table) => ({ ...table, scenes: [], tokens: [], creatures: [] }));
  });
  expect(screen.getByText("This campaign has no scenes yet")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Scene of the players/ })).toBeNull();
  await user.click(tab("Creatures"));
  expect(screen.getByText(/^You can prepare the creatures now/)).toBeTruthy();
  await user.click(tab("Players"));
  expect(screen.getByText(/^Make a scene from an image first/)).toBeTruthy();
  await user.keyboard("swf{Escape}");
  expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
});

test.each([
  ["Scale and grid", "g"],
  ["framing", "f"],
])("while %s has the arrow keys, nothing can be selected or moved", async (_, key) => {
  const { user, table } = await openTable();
  const before = table();
  view.visibleRect = { x: 0, y: 0, width: 1e5, height: 1e5 };
  await user.keyboard(`l${key}l{ArrowRight}`);
  expect(screen.getByRole("button", { name: "Select the tokens in view" })).toHaveProperty("disabled", true); // prettier-ignore
  click("mira-token");
  click("ogre-token", true);
  act(() => options?.onContextMenu?.({ tokenId: "ogre-token", position: [0, 0], square: null, source: new MouseEvent("contextmenu") })); // prettier-ignore
  expect(screen.queryByRole("menu")).toBeNull();
  expect(selectedIds()).toEqual([]);
  await user.keyboard("{ArrowRight}{Escape}{ArrowDown}");
  expect(selectedIds()).toEqual([]);
  expect(table()).toBe(before);
  await user.keyboard("l");
  expect(selectedIds()).toHaveLength(5);
});

test("while a creature is placed, no other can be selected", async () => {
  const { user, table } = await openTable((data) => {
    data.tables = data.tables.map((given) => ({
      ...given,
      tokens: given.tokens.filter(({ id }) => id !== "shade-token"),
    }));
  });
  const before = table();
  await user.click(button("Place Shade on the map"));
  await user.click(button("Mira"));
  await user.keyboard("l{ArrowRight}");
  expect(selectedIds()).toEqual([]);
  await user.keyboard("{Escape}{ArrowRight}");
  expect(table()).toBe(before);
});

test("in a group H only hides and U only shows, all with one change for the players", async () => {
  const { user, hidden, backend } = await openTable();
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  const change = vi.fn();
  players.subscribe(change);
  await waitFor(() => expect(players.getSnapshot().content).toBeTruthy());
  change.mockClear();
  for (const id of ["mira", "ogre", "shade"]) click(`${id}-token`, true);
  await user.keyboard("h");
  await waitFor(() => expect(hidden()).toHaveLength(3));
  expect(change).toHaveBeenCalledOnce();
  await user.keyboard("h");
  expect(hidden()).toHaveLength(3);
  await user.keyboard("u");
  await waitFor(() => expect(hidden()).toEqual([]));
  expect(change).toHaveBeenCalledTimes(2);
});

test("the question about a scene closes when another window deletes it", async () => {
  const { user, backend, table } = await openTable((data) =>
    addScene(data, "Crypt", {
      grid: provisionalGrid(data.tables[0]?.scenes[0]?.image ?? { width: 1, height: 1 }),
    }),
  );
  await user.click(tab("Scenes"));
  await user.click(button("Show Crypt to the players"));
  expect(screen.getByRole("alertdialog")).toBeTruthy();
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
  await act(() => other.send({ type: "delete_scene", sceneId: "crypt" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.getByText("The scene Crypt has been deleted.")).toBeTruthy();
  expect(table().session.sceneId).toBe("sample-scene");
});

test("a link that another window replaced or revoked is read again with the focus", async () => {
  const { user, backend } = await openTable();
  await user.click(tab("Players"));
  const open = await screen.findByRole("link", { name: "Open the screen" });
  const answer = await backend.requests.createPlayersLink("sample");
  const key = answer.ok ? answer.value : "";
  fireEvent.focus(window);
  await waitFor(() => expect(open.getAttribute("href")).toContain(key));
  await backend.requests.revokePlayersLink("sample");
  act(() => screen.getByLabelText("Language of the players' screen").focus());
  act(() => open.focus());
  expect(await screen.findByText(/^There is no link yet/)).toBeTruthy();
});
