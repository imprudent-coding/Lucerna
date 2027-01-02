// @vitest-environment jsdom
import type { FoundGrid, Point } from "@lucerna/engine";
import type { ImageSize, Language, Scene } from "@lucerna/schema";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { GmTable } from "../src/backend/backend.ts";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { searchGrid } from "../src/gm/tools/scale/search.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { createMapView, type MapDragEvent, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts"; // prettier-ignore

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
vi.mock("../src/gm/tools/scale/search.ts", () => ({ searchGrid: vi.fn() }));

const SCALE = 0.5;
function createFakeView() {
  return {
    canvas: document.createElement("canvas"),
    update: vi.fn<MapView["update"]>(),
    fit: vi.fn(),
    showRect: vi.fn<MapView["showRect"]>(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    panBy: vi.fn(),
    centerOn: vi.fn(),
    holdPan: vi.fn(),
    cancelDrag: vi.fn(() => false),
    draw: vi.fn<MapView["draw"]>(),
    setCursor: vi.fn(),
    retryImages: vi.fn(),
    camera: { center: [0, 0], scale: SCALE },
    toClient: ([x, y]: Point): Point => [x * SCALE, y * SCALE],
    visibleRect: { x: 0, y: 0, width: 2000, height: 1400 },
    dispose: vi.fn(),
  };
}
let view: ReturnType<typeof createFakeView>;
let options: MapViewOptions | undefined;
/** What the search in the drawing gives, when the test decides so. */
let endSearch: (found: FoundGrid | null) => void;

// jsdom does not have these.
beforeAll(() => {
  const prototype = HTMLDialogElement.prototype;
  prototype.showModal = function () {
    this.open = true;
  };
  prototype.close = function () {
    this.open = false;
  };
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createMapView).mockImplementation((_, given) => {
    options = given;
    view = createFakeView();
    return Promise.resolve(view as unknown as MapView);
  });
  vi.mocked(searchGrid).mockImplementation(
    () =>
      new Promise((resolve) => {
        endSearch = resolve;
      }),
  );
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

const SIZE: ImageSize = { width: 6600, height: 4000 };

async function openTable(
  change: (data: MemoryData) => void = () => {},
  {
    language = "en",
    size = SIZE,
    send,
  }: { language?: Language; size?: ImageSize; send?: GmTable["send"] } = {},
) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data, () => Promise.resolve(size));
  if (send) {
    const open = backend.openGmTable.bind(backend);
    backend.openGmTable = (id) => ({ ...open(id), send });
  }
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
  window.history.replaceState(null, "", "/#/campaigns/sample");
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
  return { backend, data, table, players, user: userEvent.setup() };
}

const withoutScenes = (data: MemoryData) => {
  data.tables = data.tables.map((table) => {
    const session = { ...table.session };
    delete session.sceneId;
    const empty = { ...table, scenes: [], tokens: [], session };
    delete empty.scene;
    return empty;
  });
};
const addScenes =
  (...names: string[]) =>
  (data: MemoryData) => {
    data.tables = data.tables.map((table) => {
      const [scene] = table.scenes;
      if (!scene) return table;
      const bare = { ...scene, walls: [], openings: [], lights: [], zones: [] };
      const others = names.map((name, i): Scene => ({ ...bare, id: name.toLowerCase(), name, order: i + 1 })); // prettier-ignore
      return { ...table, scenes: [scene, ...others] };
    });
  };

const pngFile = (name: string) =>
  new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], name, {
    type: "image/png",
  });
const dropFiles = (...files: File[]) =>
  fireEvent.drop(window, { dataTransfer: { types: ["Files"], files } });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const openScenes = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("tab", { name: "Scenes" }));
const findScale = () => screen.findByRole("heading", { level: 2, name: "Scale and grid" });
const drag = (from: Point, ...to: Point[]) => {
  const send = (phase: MapDragEvent["phase"], position: Point) =>
    act(() => {
      options?.onDrag?.({ phase, start: from, position, pointerType: "mouse", shiftKey: false, altKey: false, ctrlKey: false }); // prettier-ignore
    });
  send("start", from);
  for (const point of to) send("move", point);
  send("end", to.at(-1) ?? from);
};

test("an image dropped on the window becomes a scene with the grid of its name", async () => {
  const { table, user, players } = await openTable(withoutScenes);
  expect(screen.getByText("This campaign has no scenes yet")).toBeTruthy();
  const seen = players.getSnapshot().content;
  expect(seen).toMatchObject({ stage: "table" });
  fireEvent.dragOver(window, { dataTransfer: { types: ["Files"], files: [] } });
  expect(screen.getByText("Drop the image to make a scene of it")).toBeTruthy();
  dropFiles(pngFile("old_mill_[33x20].png"));

  const title = await findScale();
  await waitFor(() => expect(document.activeElement).toBe(title));
  expect(screen.getByText(/^From the name of the file, the map is 33 × 20 squares/)).toBeTruthy();
  expect(screen.getByText("The map is 33 × 20 squares of 200 pixels.")).toBeTruthy();
  const [scene] = table().scenes;
  expect(scene).toMatchObject({ name: "Old mill", grid: { size: 200, offsetX: 0, offsetY: 0 } });
  expect(window.location.hash).toBe(`#/campaigns/sample/scenes/${scene?.id}`);
  // Its own lines, in place of those of the map.
  await waitFor(() => expect(view.update.mock.lastCall?.[0].grid.isShown).toBe(false));

  // The drawing is more exact.
  await act(async () => {
    endSearch({ grid: { size: 199.5, offsetX: 4, offsetY: 6 }, confidence: 1 });
    await Promise.resolve();
  });
  await user.click(button("Use this grid"));
  await waitFor(() =>
    expect(table().scenes[0]?.grid).toEqual({ size: 199.5, offsetX: 4, offsetY: 6 }),
  );
  expect(screen.getByText("Grid saved: 33 × 20 squares.")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("group", { name: "Map" }));
  await waitFor(() => expect(view.update.mock.lastCall?.[0].grid.isShown).toBe(true));
  // The players know nothing of a scene that is being prepared.
  expect(players.getSnapshot().content).toBe(seen);
});

test("the progress can be seen and cancelled", async () => {
  const { backend, user, table } = await openTable(addScenes("Crypt"));
  const signals: AbortSignal[] = [];
  let progress: ((part: number) => void) | undefined;
  backend.requests.uploadImage = (_campaign, _kind, _file, given) => {
    if (given?.signal) signals.push(given.signal);
    progress = given?.onProgress;
    return new Promise(() => {});
  };
  await openScenes(user);
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("There is no input");
  await user.upload(input, pngFile("mill.png"));
  await waitFor(() => expect(progress).toBeDefined());
  act(() => progress?.(0.25));
  expect(screen.getByRole("progressbar").getAttribute("value")).toBe("0.25");
  act(() => progress?.(1));
  expect(screen.getByRole("progressbar").hasAttribute("value")).toBe(false);
  expect(screen.getByText("The server is preparing the image…")).toBeTruthy();
  await user.click(button("Cancel"));
  expect(signals.at(-1)?.aborted).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(table().scenes).toHaveLength(2);
});

test("a wrong file is refused before it is sent, and another can be chosen", async () => {
  const { backend, user, table } = await openTable(withoutScenes);
  const upload = vi.spyOn(backend.requests, "uploadImage");
  dropFiles(new File(["<svg></svg>"], "map.png"));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText(/Choose a PNG, JPEG or WebP/)).toBeTruthy();
  expect(upload).not.toHaveBeenCalled();
  const input = dialog.querySelector("input");
  if (!input) throw new Error("There is no input");
  await user.upload(input, pngFile("mill.png"));
  await findScale();
  expect(table().scenes).toHaveLength(1);

  dropFiles(pngFile("a.png"), pngFile("b.png"));
  expect(screen.getByText("Drop one image at a time.")).toBeTruthy();
});

test("a lost connection during the upload can be tried again", async () => {
  const { backend, user, table } = await openTable(withoutScenes);
  const upload = vi
    .spyOn(backend.requests, "uploadImage")
    .mockResolvedValue({ ok: false, error: { code: "connection_lost", params: {} } });
  dropFiles(pngFile("mill.png"));
  await user.click(await screen.findByRole("button", { name: "Try again" }));
  upload.mockRestore();
  await user.click(await screen.findByRole("button", { name: "Try again" }));
  await findScale();
  expect(table().scenes).toHaveLength(1);
});

test("the list says what the players see, and opens another scene only for the GM", async () => {
  const { user, players } = await openTable(addScenes("Crypt", "Tower"));
  await openScenes(user);
  expect(screen.getByText("The players see: The old house")).toBeTruthy();
  const seen = players.getSnapshot().content;
  await user.click(button("Crypt"));
  expect(window.location.hash).toBe("#/campaigns/sample/scenes/crypt");
  expect(screen.getByRole("button", { name: "Crypt", pressed: true })).toBeTruthy();
  expect(screen.getByRole("button", { name: /^The old house/, pressed: false }).textContent).toContain("Players"); // prettier-ignore
  expect(screen.getByText("The players see: The old house")).toBeTruthy();
  expect(players.getSnapshot().content).toBe(seen);
  await waitFor(() => expect(view.update.mock.lastCall?.[0].tokens).toEqual([]));
});

test("the scenes are renamed, moved and deleted", async () => {
  const { user, table } = await openTable(addScenes("Crypt", "Tower"));
  await openScenes(user);
  const choose = async (scene: string, action: string) => {
    await user.click(button(`Actions for ${scene}`));
    await user.click(screen.getByRole("menuitem", { name: action }));
  };
  const order = () =>
    table()
      .scenes.toSorted((a, b) => (a.order ?? 0) - (b.order ?? 0))
      .map(({ name }) => name);

  await choose("Tower", "Move up");
  await waitFor(() => expect(order()).toEqual(["The old house", "Tower", "Crypt"]));
  expect(await screen.findByText("Tower: place 2 of 3")).toBeTruthy();
  expect(document.activeElement).toBe(button("Actions for Tower"));
  await user.click(button("Actions for Crypt"));
  expect(screen.getByRole("menuitem", { name: "Move down" }).hasAttribute("disabled")).toBe(true);
  await user.keyboard("{Escape}");

  await choose("Crypt", "Rename…");
  const field = screen.getByLabelText("Name");
  await user.clear(field);
  await user.type(field, "Deep crypt{Enter}");
  await waitFor(() => expect(order()).toContain("Deep crypt"));

  await choose("The old house", "Delete…");
  const dialog = screen.getByRole("alertdialog", { name: "Delete The old house?" });
  expect(within(dialog).getByText(/^The players are seeing this scene/)).toBeTruthy();
  await user.click(within(dialog).getByRole("button", { name: "Delete the scene" }));
  await waitFor(() => expect(order()).toEqual(["Tower", "Deep crypt"]));
  expect(screen.getByText("The players do not see any scene yet.")).toBeTruthy();
});

test("another image keeps what is on the map, or says why it cannot", async () => {
  const { user, table } = await openTable(undefined, { size: { width: 1000, height: 1000 } });
  const before = table();
  await openScenes(user);
  await user.click(button("Actions for The old house"));
  await user.click(screen.getByRole("menuitem", { name: "Replace the image…" }));
  const dialog = screen.getByRole("dialog", { name: "Replace the image of The old house" });
  expect(within(dialog).getByText(/^An image with other proportions/)).toBeTruthy();
  const input = dialog.querySelector("input");
  if (!input) throw new Error("There is no input");
  await user.upload(input, pngFile("other.png"));
  expect(await within(dialog).findByText(/^The image has different proportions/)).toBeTruthy();
  expect(within(dialog).getByText(/^This scene has walls/)).toBeTruthy();
  expect(table()).toBe(before);
});

test("correcting the scale changes only the grid, for the players too", async () => {
  const { user, table, players } = await openTable();
  const before = table();
  const [scene] = before.scenes;
  const seen = players.getSnapshot().content;
  await user.keyboard("g");
  await findScale();
  // Three squares of 90 pixels, from a corner that is not on the old lines.
  drag([33, 47], [200, 200], [303, 317]);
  expect(screen.getByText(/squares of 90 pixels\.$/)).toBeTruthy();
  expect(table()).toBe(before);
  await user.click(button("Use this grid"));
  await waitFor(() => expect(table()).not.toBe(before));

  const grid = { size: 90, offsetX: 33, offsetY: 47 };
  expect(table()).toEqual({
    ...before,
    scene: { ...scene, grid },
    scenes: [{ ...scene, grid }],
    // Any first command saves what the characters have in sight. The players had it already.
    exploration: expect.objectContaining({ sceneId: scene?.id }) as object,
    explorations: [table().exploration],
  });
  expect(scene?.walls.length).toBeGreaterThan(10);
  expect(before.tokens.length).toBeGreaterThan(3);
  const now = players.getSnapshot().content;
  if (seen?.stage !== "table" || now?.stage !== "table") throw new Error("There is no table");
  // The lights are measured in squares, so they can reach farther.
  const exploration = now.scene?.exploration;
  expect(now).toEqual({ ...seen, scene: { ...seen.scene, grid, exploration } });
  // And on the map.
  const shown = view.update.mock.lastCall?.[0];
  expect(shown?.grid).toMatchObject(grid);
  for (const token of before.tokens) {
    expect(shown?.tokens.find(({ id }) => id === token.id)?.position).toEqual(token.position);
  }
});

test("a rectangle is corrected by its corners, goes farther away, and a drag can be cancelled", async () => {
  const { user } = await openTable(withoutScenes);
  dropFiles(pngFile("mill.png"));
  await findScale();
  expect(screen.getByText("Looking for the grid in the drawing…")).toBeTruthy();
  await act(async () => {
    endSearch(null);
    await Promise.resolve();
  });
  expect(screen.getByText(/^No grid was found in the drawing: drag over 3 × 3/)).toBeTruthy();
  // Nothing is proposed as if it were known.
  expect(screen.queryByText(/^The map is/)).toBeNull();
  await user.click(button("Use this grid"));
  await findScale();
  drag([200, 200], [794, 794]);
  expect(screen.getByText(/squares of 198 pixels\.$/)).toBeTruthy();
  // By its bottom right corner.
  drag([796, 790], [800, 800]);
  expect(screen.getByText(/squares of 200 pixels\.$/)).toBeTruthy();
  const corner = button("Bottom right corner");
  corner.focus();
  await user.keyboard("{Shift>}{ArrowRight}{ArrowDown}{/Shift}{ArrowLeft}");
  expect(screen.getByText(/squares of 20[23]\.\d+ pixels\.$/)).toBeTruthy();
  await user.keyboard("{Shift>}{ArrowLeft}{ArrowUp}{/Shift}{ArrowRight}");
  expect(screen.getByText(/squares of 200 pixels\.$/)).toBeTruthy();

  await user.click(button("Make the rectangle larger"));
  expect(screen.getByLabelText<HTMLInputElement>("Squares across").value).toBe("12");
  expect(view.showRect.mock.lastCall?.[0]).toMatchObject({ x: 2000, width: 1200 });
  expect(screen.getByText(/^The rectangle is now larger/)).toBeTruthy();

  const at = (phase: MapDragEvent["phase"], position: Point) =>
    act(() => {
      options?.onDrag?.({ phase, start: [3000, 3000], position, pointerType: "mouse", shiftKey: false, altKey: false, ctrlKey: false }); // prettier-ignore
    });
  at("start", [3000, 3000]);
  at("move", [3900, 3900]);
  expect(screen.queryByText(/squares of 200 pixels\.$/)).toBeNull();
  at("cancelled", [3900, 3900]);
  expect(screen.getByText(/squares of 200 pixels\.$/)).toBeTruthy();
  // The number of squares can be given after the rectangle.
  await user.clear(screen.getByLabelText("Squares across"));
  await user.type(screen.getByLabelText("Squares across"), "24");
  await user.clear(screen.getByLabelText("Squares down"));
  await user.type(screen.getByLabelText("Squares down"), "24");
  expect(screen.getByText(/squares of 1\d\d(\.\d+)? pixels\.$/)).toBeTruthy();
});

test("a map without a grid takes its width, or a known distance, all from the keyboard", async () => {
  const { user, table } = await openTable(withoutScenes, { language: "it" });
  dropFiles(pngFile("mulino.png"));
  await screen.findByRole("heading", { level: 2, name: "Scala e griglia" });
  await act(async () => {
    endSearch(null);
    await Promise.resolve();
  });
  await user.click(screen.getByLabelText("La larghezza della mappa in caselle"));
  const width = screen.getByLabelText("Caselle in tutta la larghezza");
  await user.clear(width);
  await user.type(width, "33");
  expect(screen.getByText("La mappa è di 33 × 20 caselle da 200 pixel.")).toBeTruthy();

  await user.click(screen.getByLabelText("Una distanza conosciuta"));
  await user.click(button("Metti i due punti al centro"));
  const second = button("Secondo punto");
  second.focus();
  await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
  // 1000 pixels and ten more are 7.5 metres, so 5 squares.
  await user.selectOptions(screen.getByLabelText("Unità"), "metri");
  const distance = screen.getByLabelText("Distanza");
  await user.clear(distance);
  await user.type(distance, "7.5");
  expect(screen.getByText(/caselle da 202 pixel\.$/)).toBeTruthy();
  act(() => options?.onClick?.({ tokenId: null, position: [212, 222], square: null, source: new MouseEvent("click") })); // prettier-ignore

  const size = screen.getByLabelText("Casella");
  size.focus();
  await user.keyboard("{ArrowDown}");
  await user.click(button("Da sinistra: 0,5 in più"));
  await user.click(button("Usa questa griglia"));
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(201.95));
  expect(table().scenes[0]?.grid.offsetX).toBeCloseTo(10.5);
});

test("leaving the scale step changes nothing", async () => {
  const { user, table } = await openTable();
  const before = table();
  await user.keyboard("g");
  await findScale();
  expect(button("Side panel").hasAttribute("disabled")).toBe(true);
  drag([33, 47], [303, 317]);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("heading", { level: 2, name: "Scale and grid" })).toBeNull();
  expect(screen.getByRole("tab", { name: "Scenes" })).toBeTruthy();
  expect(table()).toBe(before);
});

test("the search does not change a grid that the user is correcting", async () => {
  const { user } = await openTable(withoutScenes);
  dropFiles(pngFile("mill 33x20.png"));
  await findScale();
  await user.click(button("Square: 0.05 more"));
  await act(async () => {
    endSearch({ grid: { size: 199, offsetX: 4, offsetY: 6 }, confidence: 1 });
    await Promise.resolve();
  });
  expect(screen.getByText(/squares of 200\.05 pixels\.$/)).toBeTruthy();
  expect(screen.getByText("A grid was found, but your correction was kept.")).toBeTruthy();
  await user.click(button("Use the grid that was found"));
  expect(screen.getByText(/squares of 199 pixels\.$/)).toBeTruthy();
});

const giveAnswer = (found: FoundGrid | null) =>
  act(async () => {
    endSearch(found);
    await Promise.resolve();
  });
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const write = async (user: ReturnType<typeof userEvent.setup>, label: string, text: string) => {
  await user.clear(field(label));
  await user.type(field(label), text);
};

test("a saved grid is where the next correction starts", async () => {
  const { user, table } = await openTable(withoutScenes);
  dropFiles(pngFile("mill 33x20.png"));
  await findScale();
  await giveAnswer(null);
  await write(user, "Square", "100");
  await user.keyboard("{Enter}{Enter}");
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(100));
  await screen.findByText("Grid saved: 66 × 40 squares.");

  vi.mocked(searchGrid).mockClear();
  await user.keyboard("g");
  await findScale();
  expect(screen.getByText(/squares of 100 pixels\.$/)).toBeTruthy();
  expect(searchGrid).not.toHaveBeenCalled();
  await user.click(button("Square: 0.05 more"));
  await user.click(button("Use this grid"));
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(100.05));
  // Only the last one is shown.
  expect(screen.getAllByText(/^Grid saved/)).toHaveLength(1);

  // Only when asked.
  await user.keyboard("g");
  await findScale();
  await user.click(screen.getByLabelText("Found by the program"));
  await waitFor(() => expect(searchGrid).toHaveBeenCalled());
});

test("the drawing wins over a name that says something else", async () => {
  await openTable(withoutScenes);
  dropFiles(pngFile("mill 33x20.png"));
  await findScale();
  await giveAnswer({ grid: { size: 190, offsetX: 50, offsetY: 50 }, confidence: 1 });
  expect(screen.getByText(/squares of 190 pixels\.$/)).toBeTruthy();
  expect(screen.getByText(/^The drawing has a grid that is different from the name/)).toBeTruthy();
});

test("a scene left without a grid says so, and asks again", async () => {
  const { user } = await openTable(withoutScenes);
  dropFiles(pngFile("mill.png"));
  await findScale();
  await giveAnswer(null);
  await user.click(button("Cancel"));
  expect(screen.getByText(/^This scene has no grid yet/)).toBeTruthy();
  expect(screen.getByText("Grid to set")).toBeTruthy();
  await waitFor(() => expect(view.update.mock.lastCall?.[0].grid.isShown).toBe(false));
  await user.keyboard("g");
  await findScale();
  expect(screen.queryByText(/^The map is/)).toBeNull();
});

test("a number that cannot be used is an error, and is not applied", async () => {
  const { user, table } = await openTable(withoutScenes);
  dropFiles(pngFile("mill.png"));
  await findScale();
  await giveAnswer(null);
  const before = table();
  const expectRefused = async (error: string) => {
    expect(screen.getByText(error)).toBeTruthy();
    expect(screen.queryByText(/^The map is/)).toBeNull();
    await user.click(button("Use this grid"));
    await user.keyboard("{Enter}");
    expect(table()).toBe(before);
  };
  drag([200, 200], [800, 800]);
  for (const text of ["0", "5000", "2.5", " "]) {
    await write(user, "Squares across", text);
    await expectRefused("Write a whole number from 1 to 825.");
  }
  await write(user, "Squares across", "300");
  await write(user, "Squares down", "300");
  await expectRefused("A square must be from 8 to 6,600 pixels.");

  await user.click(screen.getByLabelText("The width of the map in squares"));
  for (const text of ["2000", "0", " "]) {
    await write(user, "Squares across the whole map", text);
    await expectRefused("Write a number from 1 to 825.");
  }
  await write(user, "Squares across the whole map", "66");
  for (const text of ["3", "9000", "x"]) {
    await write(user, "Square", text);
    await user.tab();
    await expectRefused("A square must be from 8 to 6,600 pixels.");
    expect(field("Square").value).toBe(text);
  }
  await write(user, "Square", "100");
  await user.keyboard("{Enter}{Enter}");
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(100));
});

test("an image of one pixel has one square, and every limit makes sense", async () => {
  const { user, table } = await openTable(withoutScenes, { size: { width: 1, height: 1 } });
  dropFiles(pngFile("dot.png"));
  await findScale();
  await giveAnswer(null);
  expect(document.querySelector(".field-error")).toBe(null);
  await write(user, "Squares across", "2");
  expect(screen.getByText("Write a whole number from 1 to 1.")).toBeTruthy();
  await write(user, "Squares across", "1");
  await user.click(button("Put a rectangle on the map"));
  expect(document.querySelector(".field-error")).toBe(null);
  await user.click(screen.getByLabelText("The width of the map in squares"));
  expect(document.querySelector(".field-error")).toBe(null);
  await user.click(button("Use this grid"));
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(8));
});

test("Enter and Escape work in the fields, and a comma is for the decimals", async () => {
  const { user, table } = await openTable(withoutScenes);
  dropFiles(pngFile("mill.png"));
  await findScale();
  await giveAnswer(null);
  await write(user, "Square", "110,35{Enter}");
  expect(screen.getByText(/squares of 110\.35 pixels\.$/)).toBeTruthy();
  expect(table().scenes[0]?.grid.size).not.toBe(110.35);
  await user.type(field("Square"), "{Enter}");
  await waitFor(() => expect(table().scenes[0]?.grid.size).toBe(110.35));
  await user.keyboard("g");
  await findScale();
  await user.type(field("Squares across"), "{Escape}");
  expect(screen.queryByRole("heading", { level: 2, name: "Scale and grid" })).toBeNull();
});

test("a correction moves the rectangle and the grid together", async () => {
  const { user } = await openTable();
  await user.keyboard("g");
  await findScale();
  drag([400, 500], [670, 770]);
  await write(user, "Square", "100");
  await user.keyboard("{Enter}");
  // 400 and 500 are on the lines, as the first corner of the rectangle.
  expect([field("From the left").value, field("From the top").value]).toEqual(["0", "0"]);
  const corner = button("Bottom right corner");
  corner.focus();
  await user.keyboard("{ArrowRight}");
  expect(screen.getByText(/squares of 100\.17 pixels\.$/)).toBeTruthy();
  expect(Number(field("From the left").value)).toBeCloseTo(400 % (100 + 1 / 6), 2);
});

test("a correction is still there if the saving fails", async () => {
  let end: ((result: Awaited<ReturnType<GmTable["send"]>>) => void) | undefined;
  const { user } = await openTable(undefined, {
    send: () =>
      new Promise((resolve) => {
        end = resolve;
      }),
  });
  await user.keyboard("g");
  await findScale();
  drag([33, 47], [303, 317]);
  await user.click(button("Use this grid"));
  await user.keyboard("{Escape}");
  await user.type(field("Square"), "{Escape}");
  await act(async () => {
    end?.({ ok: false, error: { code: "connection_lost", params: {} } });
    await Promise.resolve();
  });
  expect(screen.getByText(/squares of 90 pixels\.$/)).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("heading", { level: 2, name: "Scale and grid" })).toBeNull();
});

test("a scene deleted in another window is announced, and its tool is closed", async () => {
  const { backend, user } = await openTable(addScenes("Crypt"));
  await openScenes(user);
  await user.click(button("Crypt"));
  await user.keyboard("g");
  await findScale();
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
  await act(async () => {
    await other.send({ type: "delete_scene", sceneId: "crypt" });
  });
  expect(await screen.findByText("The scene Crypt has been deleted.")).toBeTruthy();
  expect(screen.queryByRole("heading", { level: 2, name: "Scale and grid" })).toBeNull();
});

test("the GM is told when a scene stored before has too much light", async () => {
  await openTable((data) => {
    data.tables = data.tables.map((table) => {
      const [scene] = table.scenes;
      if (!scene) return table;
      // Walls that all cross each other under each door.
      const walls = Array.from({ length: 60 }, (_, i) => ({ id: `wall-${i}`, points: [[100 + (i % 30) * 0.06, 0], [101.8 - ((i * 7) % 30) * 0.06, 2000]] as Point[] })); // prettier-ignore
      const openings = Array.from({ length: 10 }, (_, i) => ({ id: `door-${i}`, type: "window" as const, from: [100.9, 100 + i] as Point, to: [100.9, 1900 + i] as Point })); // prettier-ignore
      const heavy: Scene = { ...scene, walls, openings } as Scene;
      return { ...table, scene: heavy, scenes: [heavy, ...table.scenes.slice(1)] };
    });
  });
  expect(await screen.findByText(/too many walls, lights, windows or creatures/)).toBeTruthy();
});
