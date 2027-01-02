// @vitest-environment jsdom
import { commandSchema, type PlayersView, type TableState } from "@lucerna/schema";
import { playersView } from "@lucerna/table";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { IMAGES, SECRET, tableState } from "../../../packages/table/test/fixtures.ts";
import { makeRandom, randomFields } from "../../../packages/table/test/random-commands.ts";
import { App } from "../src/App.tsx";
import type { BackendError, CommandInput, TableSnapshot } from "../src/backend/backend.ts";
import { createMemoryBackend, type MemoryBackend } from "../src/backend/memory-backend.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { createMapView, type MapModel, type MapViewOptions } from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

const KEY = "the-key-of-the-screen";
const TITLE = "Lucerna: virtual tabletop";

let options: MapViewOptions | undefined;
let models: MapModel[] = [];
let openViews = 0;
const retryImages = vi.fn();

beforeEach(() => {
  // jsdom cannot make them.
  URL.createObjectURL = () => "blob:picture";
  URL.revokeObjectURL = () => {};
  models = [];
  openViews = 0;
  options = undefined;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(createMapView).mockImplementation((_, given) => {
    options = given;
    openViews++;
    const view = {
      update: (model: MapModel) => {
        models.push(model);
        options?.onImageShown?.();
      },
      retryImages,
      dispose: () => void openViews--,
    };
    return Promise.resolve(view as never);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"]) {
    Reflect.deleteProperty(document, name);
  }
  Reflect.deleteProperty(navigator, "wakeLock");
  window.location.hash = "";
});

function makeBackend(change: (state: TableState) => void = () => {}): MemoryBackend {
  const state = tableState();
  change(state);
  return createMemoryBackend({
    users: [{ id: "u1", name: "gm", role: "gm", disabled: false, password: "a password" }],
    tables: [state],
    images: new Map(
      Object.entries(IMAGES).map(([id, size]) => [id, { ...size, source: new Blob([id]) }]),
    ),
    playersKeys: new Map([[KEY, "c1"]]),
    currentUserId: "u1",
  });
}

async function open(backend: MemoryBackend, key = KEY) {
  window.location.hash = `#/players/${key}`;
  const i18n = createI18n("en");
  syncDocument(i18n);
  const page = render(
    <I18nextProvider i18n={i18n}>
      <App backend={backend} />
    </I18nextProvider>,
  );
  await wait(10);
  return page;
}

const wait = (duration: number) => act(() => vi.advanceTimersByTimeAsync(duration));
const text = () => document.body.textContent;

/** The page with a connection that the test decides. */
async function openWith(first: TableSnapshot<PlayersView>) {
  let snapshot = first;
  const listeners = new Set<() => void>();
  const backend = makeBackend();
  backend.openPlayersTable = () => ({
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    imageSource: (id) => id,
  });
  await open(backend);
  return (next: Partial<TableSnapshot<PlayersView>>) =>
    act(async () => {
      snapshot = { ...snapshot, ...next };
      for (const listener of listeners) listener();
      await Promise.resolve();
    });
}

const emptyTable: PlayersView = {
  stage: "table",
  visionMode: "everything",
  language: "en",
  distanceUnit: "metres",
  creatures: [],
  initiative: [],
};
const withScene: PlayersView = {
  ...emptyTable,
  scene: {
    image: { fileId: "map", width: 100, height: 100 },
    grid: { size: 10, offsetX: 0, offsetY: 0 },
    ambientLight: "day",
    walls: [],
    openings: [],
    lights: [],
    zones: [],
    effects: [],
    tokens: [],
  },
};
const connecting = { connection: "connecting", content: null, error: null } as const;

test("says that it is connecting, then that nobody answers, then that the game is about to begin", async () => {
  const change = await openWith(connecting);
  expect(text()).toBe("Connecting…");
  await wait(7000);
  expect(text()).toBe("Lucerna does not answer. This screen keeps trying by itself.");
  await change({ connection: "connected", content: emptyTable });
  expect(text()).toBe("The game is about to begin");
  expect(document.title).toBe(TITLE);
  await change({ content: { ...emptyTable, language: "it" } });
  expect(text()).toBe("La partita sta per cominciare");
  expect(document.documentElement.lang).toBe("it");
});

test("keeps the map while the connection is lost, and says so only after a while", async () => {
  const change = await openWith({ ...connecting, connection: "connected", content: withScene });
  const shown = models.length;
  expect(text()).toBe("");
  await change({ connection: "reconnecting" });
  await wait(4000);
  expect(text()).toBe("");
  await change({ connection: "connected" });
  retryImages.mockClear();
  await change({ connection: "reconnecting" });
  await wait(4000);
  expect(text()).toBe("");
  await wait(3000);
  expect(text()).toBe("Connection lost");
  expect(models).toHaveLength(shown);
  expect(openViews).toBe(1);
  await change({ connection: "connected" });
  expect(text()).toBe("");
  expect(retryImages).toHaveBeenCalledOnce();
});

test("a page opened while the screen is frozen does not wait for a map", async () => {
  const content: PlayersView = {
    stage: "frozen",
    visionMode: "frozen",
    language: "en",
    distanceUnit: "metres",
  };
  const change = await openWith({ ...connecting, connection: "connected", content });
  expect(text()).toBe("The game will go on in a moment");
  await change({ content: withScene });
  expect(text()).toBe("");
  await change({ content });
  expect(text()).toBe("");
  expect(openViews).toBe(1);
});

test("the last view is drawn even if the screen is frozen before the map is ready", async () => {
  const make = vi.mocked(createMapView).getMockImplementation();
  let isReady = () => {};
  const ready = new Promise<void>((resolve) => (isReady = resolve));
  vi.mocked(createMapView).mockImplementation(async (...given) => {
    await ready;
    if (!make) throw new Error("There is no view");
    return make(...given);
  });
  const change = await openWith({ ...connecting, connection: "connected", content: withScene });
  await change({
    content: { stage: "frozen", visionMode: "frozen", language: "en", distanceUnit: "metres" },
  });
  expect(text()).toBe("Loading the map…");
  isReady();
  await wait(10);
  expect(text()).toBe("");
  expect(models).toHaveLength(1);
});

test.each<[BackendError, RegExp]>([
  [{ code: "link_not_valid", params: {} }, /This link is no longer valid/],
  [
    { code: "unsupported_protocol_version", params: { supported: 9, received: 2 } },
    /Lucerna was updated\. Reload this page\.$/,
  ],
  [{ code: "internal_error", params: {} }, /unexpected error/],
])("removes the map and says why when it is closed: %o", async (error, reason) => {
  const change = await openWith({ ...connecting, connection: "connected", content: withScene });
  expect(openViews).toBe(1);
  await change({ connection: "closed", content: null, error });
  expect(openViews).toBe(0);
  expect(screen.getByRole("heading").textContent).toBe("This screen cannot be opened");
  expect(text()).toMatch(reason);
  await wait(10_000);
  for (const role of ["button", "link"]) expect(screen.queryByRole(role)).toBeNull();
  expect(document.title).toBe(TITLE);
});

test("the page says that another map is loading or fails, and the console stays empty", async () => {
  const logs = (["error", "warn", "log"] as const).map((name) => vi.spyOn(console, name));
  vi.mocked(createMapView).mockImplementationOnce((_, given) => {
    options = given;
    return Promise.resolve({ update() {}, retryImages, dispose() {} } as never);
  });
  await openWith({ ...connecting, connection: "connected", content: withScene });
  expect(text()).toBe("Loading the map…");
  act(() => options?.onImageError?.(new Error("HTTP 503")));
  expect(text()).toBe("The image of the map cannot be loaded.");
  act(() => options?.onImageShown?.());
  expect(text()).toBe("");
  act(() => options?.onImageLoading?.());
  expect(text()).toBe("Loading the map…");
  act(() => options?.onImageError?.(new Error("HTTP 503")));
  expect(text()).toBe("The image of the map cannot be loaded.");
  for (const log of logs) expect(log).not.toHaveBeenCalled();
});

test("opens the full screen with F or a double click, and the hint goes away", async () => {
  const request = vi.fn(() => {
    Object.assign(document, { fullscreenElement: document.documentElement });
    fireEvent(document, new Event("fullscreenchange"));
    return Promise.resolve();
  });
  const exit = vi.fn(() => Promise.resolve());
  Object.defineProperty(document, "fullscreenElement", { value: null, writable: true, configurable: true }); // prettier-ignore
  Object.defineProperty(document, "fullscreenEnabled", { value: true, configurable: true });
  Object.defineProperty(document, "exitFullscreen", { value: exit, configurable: true });
  document.documentElement.requestFullscreen = request;
  await openWith({ ...connecting, connection: "connected", content: withScene });

  const hint = "Press F or double-click for full screen";
  expect(text()).toBe(hint);
  const main = screen.getByRole("main");
  await wait(9000);
  expect(text()).toBe("");
  expect(main.className).toContain("players-idle");
  const at = (screenX: number) =>
    fireEvent(window, new MouseEvent("pointermove", { screenX, screenY: 1 }));
  at(10);
  expect(text()).toBe(hint);
  expect(main.className).not.toContain("players-idle");
  await wait(4000);
  expect(text()).toBe("");
  // The pointer is still: only the page under it changed.
  at(10);
  expect(text()).toBe("");

  fireEvent.keyDown(window, { key: "f", ctrlKey: true });
  expect(request).not.toHaveBeenCalled();
  at(20);
  fireEvent.keyDown(window, { key: "f" });
  expect(request).toHaveBeenCalledOnce();
  expect(text()).toBe("");
  fireEvent.doubleClick(main);
  expect(exit).toHaveBeenCalledOnce();
  expect(fireEvent.contextMenu(main)).toBe(false);
});

test("keeps the screen on, and asks again when the page is visible again", async () => {
  const locks: { released: boolean; release: () => Promise<void> }[] = [];
  const request = vi.fn(() => {
    const lock = { released: false, release: () => Promise.resolve(void (lock.released = true)) };
    locks.push(lock);
    return Promise.resolve(lock);
  });
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  const backend = makeBackend();
  const page = await open(backend);
  expect(request).toHaveBeenCalledOnce();
  fireEvent(document, new Event("visibilitychange"));
  expect(request).toHaveBeenCalledOnce();
  // As the browser does when the page is hidden.
  await locks[0]?.release();
  request.mockImplementationOnce(() => Promise.reject(new Error("battery")));
  fireEvent(document, new Event("visibilitychange"));
  await wait(1);
  fireEvent(document, new Event("visibilitychange"));
  await wait(1);
  expect(request).toHaveBeenCalledTimes(3);
  page.unmount();
  expect(locks.map(({ released }) => released)).toEqual([true, true]);
});

const TEXTS = new Set([
  "",
  "Connecting…",
  "Loading the map…",
  "The game is about to begin",
  "The game will go on in a moment",
  "La partita riprende tra poco",
  "Connessione in corso…",
  "Caricamento della mappa…",
  "La partita sta per cominciare",
]);

type TableView = Extract<PlayersView, { stage: "table" }>;

/** The names that the turn order shows. */
function orderOf(view: TableView | null): string[] {
  if (!view?.turn) return [];
  return view.initiative.map((id) => view.creatures.find((other) => other.id === id)?.name ?? "");
}

test.each([1, 2, 3, 4])(
  "shows only visible tokens and writes nothing of the GM, after random commands %i",
  async (seed) => {
    const logs = (["error", "warn", "info", "log", "debug"] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const backend = makeBackend();
    const gm = backend.openGmTable("c1");
    const received: string[] = [];
    /** The last view with a table: a frozen screen keeps its turn order. */
    let table: TableView | null = null;
    const openPlayersTable = backend.openPlayersTable.bind(backend);
    backend.openPlayersTable = (key) => {
      const opened = openPlayersTable(key);
      table = null;
      opened.subscribe(() => {
        received.push(JSON.stringify(opened.getSnapshot()));
        const { content } = opened.getSnapshot();
        if (content && content.stage !== "frozen")
          table = content.stage === "table" ? content : null;
      });
      return opened;
    };
    const stop = gm.subscribe(() => {});
    await wait(10);
    const state = () => gm.getSnapshot().content as TableState;
    let page = await open(backend);
    const random = makeRandom(seed);
    const types = commandSchema.options.map(({ shape }) => shape.type.value);
    let compared = 0;
    let withOrder = 0;

    for (let step = 0; step < 640; step++) {
      if (step === 320) {
        page.unmount();
        page = await open(backend);
      }
      let type = random.pick(types, "show_scene");
      if (type.startsWith("delete") && random.chance(0.6)) type = "set_token_hidden";
      const command = { type, ...randomFields(type, state(), random) } as CommandInput;
      await act(async () => {
        await Promise.all([gm.send(command), vi.advanceTimersByTimeAsync(20)]);
      });

      const { session, scene, tokens, creatures } = state();
      const html = document.documentElement.outerHTML;
      expect(html).not.toContain(SECRET);
      // Only the names in the turn order of the players are in the page, and no id.
      const order = document.querySelector(".turn-order");
      const expected = orderOf(table);
      const named = [...(order?.querySelectorAll(".turn-order-name") ?? [])];
      if (document.querySelector(".scene-map")) {
        expect(named.map((name) => name.textContent)).toEqual(expected);
      }
      for (const { id, name } of creatures) {
        if (!expected.some((known) => known.includes(name))) expect(html).not.toContain(name);
        expect(html).not.toContain(`"${id}"`);
      }
      withOrder += named.length > 0 ? 1 : 0;
      expect(TEXTS).toContain(text()?.replace(order?.textContent ?? "", ""));
      expect([TITLE, "Lucerna: tavolo da gioco virtuale"]).toContain(document.title);

      const visible = tokens.filter(({ sceneId, hidden }) => sceneId === scene?.id && !hidden);
      const model = models.at(-1);
      // A frozen screen shows what was there before.
      if (session.curtain.lowered || session.visionMode === "frozen") continue;
      if (!scene || !document.querySelector(".scene-map")) continue;
      compared++;
      const view = playersView(state());
      const inSight = view.stage === "table" ? view.scene?.tokens : undefined;
      const isInSight = ({ id }: { id: string }) => inSight?.some((token) => token.id === id);
      const drawn = session.visionMode === "everything" ? visible : visible.filter(isInSight);
      expect(model?.tokens.map(({ id }) => id)).toEqual(drawn.map(({ id }) => id));
      expect(model?.framing).toEqual(session.framing ?? null);
      expect(model?.fog === null).toBe(session.visionMode === "everything");
      const shownIds = new Set(visible.map(({ creatureId }) => creatureId));
      const sent = JSON.stringify(model) + (received.at(-1) ?? "");
      for (const creature of creatures) {
        if (creature.kind === "character" || shownIds.has(creature.id)) continue;
        if (creatures.some(({ id, name }) => shownIds.has(id) && name.startsWith(creature.name))) {
          continue;
        }
        expect(sent).not.toContain(`"${creature.name}"`);
      }
    }
    expect(compared).toBeGreaterThan(20);
    expect(withOrder).toBeGreaterThan(0);
    expect(received.length).toBeGreaterThan(20);
    expect(received.join()).not.toContain(SECRET);
    expect(received.join()).not.toContain("secret_door");
    for (const log of logs) expect(log).not.toHaveBeenCalled();
    page.unmount();
    expect(openViews).toBe(0);
    stop();
  },
  30_000,
);

test("the players' map always says what to cover, and has nothing else of the scene that it comes from", async () => {
  await open(
    makeBackend((state) => {
      for (const scene of state.scenes) scene.ambientLight = "night";
      if (state.scene) state.scene.ambientLight = "night";
    }),
  );
  expect(models.length).toBeGreaterThan(0);
  for (const model of models) {
    expect(Object.keys(model).sort()).toEqual(["fog", "framing", "grid", "image", "light", "tokens"]); // prettier-ignore
    expect(model.fog).toBeTruthy();
    expect(Object.keys(model.fog ?? {}).sort()).toEqual(["basis", "cells", "views"]);
    expect(Object.keys(model.light ?? {}).sort()).toEqual(["indoor", "lights", "outdoors"]);
  }
});
