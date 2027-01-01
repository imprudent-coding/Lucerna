// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createI18n } from "../src/i18n/i18n.ts";
import { Preview } from "../src/preview/Preview.tsx";
import { createMapView, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
vi.mock("../src/preview/map-image.ts", () => ({
  drawMapImage: () => Promise.resolve(new Blob(["map"])),
}));

/** Instead of the graphics, which need a browser. */
function createFakeView() {
  return {
    update: vi.fn<MapView["update"]>(),
    fit: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    panBy: vi.fn(),
    centerOn: vi.fn(),
    visibleRect: { x: 0, y: 0, width: 2800, height: 1960 },
    dispose: vi.fn(),
  };
}

let views: ReturnType<typeof createFakeView>[] = [];
let options: MapViewOptions | undefined;

beforeEach(() => {
  views = [];
  vi.mocked(createMapView).mockImplementation((_, given) => {
    const view = createFakeView();
    views.push(view);
    options = given;
    return Promise.resolve(view as unknown as MapView);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const renderPage = (page?: string) =>
  render(
    <StrictMode>
      <I18nextProvider i18n={createI18n("en")}>
        <Preview page={page} />
      </I18nextProvider>
    </StrictMode>,
  );

async function renderMap() {
  const page = renderPage("map");
  await waitFor(() => expect(views.at(-1)?.update).toHaveBeenCalled(), { timeout: 5_000 });
  const view = views.at(-1);
  if (!view) throw new Error("There is no view");
  const token = (id: string) => {
    const found = view.update.mock.lastCall?.[0].tokens.find((other) => other.id === id);
    if (!found) throw new Error(`There is no token ${id}`);
    return found;
  };
  return { page, view, token, user: userEvent.setup() };
}

test("the start page says that it is a preview and links the others, in both languages", async () => {
  renderPage("start");
  expect(screen.getByRole("note").textContent).toContain("not saved");
  const href = (name: string) => screen.getByRole("link", { name }).getAttribute("href");
  expect(href("Map with tokens")).toBe(`${import.meta.env.BASE_URL}map/`);
  expect(href("Light and vision demo")).toBe(`${import.meta.env.BASE_URL}demo/`);
  await userEvent.setup().click(screen.getByRole("button", { name: "Italiano" }));
  expect(screen.getByRole("note").textContent).toContain("anteprima");
});

test("the arrow keys move the focused token by one square and keep it on the map", async () => {
  const { token, user } = await renderMap();
  const [x, y] = token("wizard").position;
  screen.getByRole("button", { name: "Wizard" }).focus();
  await user.keyboard("{ArrowRight}{ArrowDown}");
  expect(token("wizard")).toMatchObject({
    position: [x + 70, y + 70],
    isSelected: true,
    isFocused: true,
  });
  await user.keyboard("{ArrowUp>40/}");
  expect(token("wizard").position).toEqual([x + 70, 35]);
  expect(screen.getByText(/^Wizard: column \d+, row 1$/)).toBeTruthy();
});

test("a token moved out of view with the keyboard is brought back into it", async () => {
  const { view, token, user } = await renderMap();
  view.visibleRect = { x: 0, y: 0, width: 1, height: 1 };
  screen.getByRole("button", { name: "Rogue" }).focus();
  await user.keyboard("{ArrowRight}");
  expect(view.centerOn.mock.lastCall?.[0]).toEqual(token("rogue").position);
});

test("a dropped token stays in its new place", async () => {
  const { token } = await renderMap();
  act(() => void options?.onTokensMove?.([{ id: "ogre", position: [700, 700] }]));
  expect(token("ogre")).toMatchObject({ position: [700, 700], isSelected: true });
  expect(screen.getByText("Ogre: column 10, row 10")).toBeTruthy();
});

test("the buttons zoom, and the arrow keys on the map move the view", async () => {
  const { view, user } = await renderMap();
  await user.click(screen.getByRole("button", { name: "Zoom in" }));
  await user.click(screen.getByRole("button", { name: "Zoom out" }));
  await user.click(screen.getByRole("button", { name: "Whole map" }));
  for (const change of [view.zoomIn, view.zoomOut, view.fit]) {
    expect(change).toHaveBeenCalledOnce();
  }
  screen.getByRole("group", { name: "Map" }).focus();
  await user.keyboard("{ArrowLeft}");
  expect(view.panBy).toHaveBeenCalledExactlyOnceWith(-80, 0);
});

test("leaving the map frees every view", async () => {
  const { page } = await renderMap();
  page.unmount();
  for (const { dispose } of views) expect(dispose).toHaveBeenCalledOnce();
});

test("without WebGL the map page says so", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(createMapView).mockRejectedValue(new Error("no WebGL"));
  renderPage("map");
  expect(
    await screen.findByText(/needs a browser with WebGL/, {}, { timeout: 5_000 }),
  ).toBeTruthy();
});
