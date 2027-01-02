// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createI18n } from "../src/i18n/i18n.ts";
import { Preview } from "../src/preview/Preview.tsx";
import { replaceTexts } from "../src/preview/texts.ts";
import { createMapView, type MapView } from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
// jsdom cannot draw.
vi.mock("../src/preview/map-images.ts", () => ({
  drawMapPart: () => Promise.resolve(new Blob(["map"])),
  drawClearing: () => Promise.resolve(new Blob(["map"])),
}));
vi.mock("../src/preview/portraits.ts", () => ({
  drawPortrait: () => Promise.resolve(new Blob(["token"])),
}));

const view = {
  canvas: document.createElement("canvas"),
  update: vi.fn<MapView["update"]>(),
  draw: vi.fn(),
  setCursor: vi.fn(),
  retryImages: vi.fn(),
  markTokens: vi.fn<MapView["markTokens"]>(),
  holdPan: vi.fn(),
  toClient: () => [0, 0],
  visibleRect: { x: 0, y: 0, width: 2000, height: 1200 },
  camera: { center: [0, 0], scale: 1 },
  dispose: vi.fn(),
};
let isGmOpen = false;

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  URL.createObjectURL = () => "blob:picture";
  URL.revokeObjectURL = () => {};
  vi.mocked(createMapView).mockResolvedValue(view as unknown as MapView);
  isGmOpen = false;
  const locks = {
    request: (_: string, run: () => Promise<unknown>) => {
      isGmOpen = true;
      return run();
    },
    query: () => Promise.resolve({ held: isGmOpen ? [{ name: "lucerna-preview-gm" }] : [] }),
  };
  Object.defineProperty(navigator, "locks", { configurable: true, value: locks });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

async function renderPage(hash = "", page = "start") {
  window.history.replaceState(null, "", `/${hash}`);
  const i18n = createI18n("en");
  replaceTexts(i18n);
  const preview = (
    <StrictMode>
      <I18nextProvider i18n={i18n}>
        <Preview page={page} />
      </I18nextProvider>
    </StrictMode>
  );
  // What is drawn waits for the sample.
  await act(async () => {
    render(preview);
    await Promise.resolve();
  });
  return userEvent.setup();
}

test("the start page says what to try and links the screens and the demo, in both languages", async () => {
  const user = await renderPage();
  expect(screen.getByRole("note").textContent).toContain("not saved");
  const link = (name: string) => screen.getByRole("link", { name });
  expect(link("Open the GM screen").getAttribute("href")).toBe("#/campaigns/sample");
  const players = link("Open the players' screen");
  expect(players.getAttribute("href")).toBe("#/players/sample-screen");
  expect(players.getAttribute("target")).toBe("_blank");
  expect(link("Light and vision demo").getAttribute("href")).toBe(
    `${import.meta.env.BASE_URL}demo/`,
  );
  await user.click(screen.getByRole("button", { name: "Italiano" }));
  expect(screen.getByRole("note").textContent).toContain("anteprima");
});

test.each(["#/login", "#/setup", "#/users", "#/settings", "#/campaigns", "#/campaigns/other"])(
  "%s, which needs the server, is the start page",
  async (hash) => {
    await renderPage(hash);
    expect(screen.getByRole("link", { name: "Open the GM screen" })).toBeTruthy();
    expect(isGmOpen).toBe(false);
  },
);

test("the GM screen has no account, keeps its state on the start page and starts again", async () => {
  const user = await renderPage("#/campaigns/sample");
  await screen.findByRole("heading", { level: 1, name: "The sunken road" });
  expect(screen.getByRole("note").textContent).toContain("not saved");
  await user.click(screen.getByRole("button", { name: /^Preview/ }));
  const items = [...screen.getByRole("menu").children].map(({ textContent }) => textContent);
  expect(items).toEqual(["English", "Italiano", "Start again"]);
  await user.keyboard("{Escape}");

  await user.click(screen.getByRole("tab", { name: "Scenes" }));
  await user.click(screen.getByRole("button", { name: "Actions for The clearing" }));
  await user.click(screen.getByRole("menuitem", { name: "Move up" }));
  const scenes = () =>
    screen
      .getAllByRole("button", { name: /^Actions for/ })
      .map((button) => button.getAttribute("aria-label")?.replace("Actions for ", ""));
  await waitFor(() => expect(scenes()[1]).toBe("The clearing"));

  await user.click(screen.getByRole("link", { name: "Start page" }));
  await user.click(await screen.findByRole("link", { name: "Open the GM screen" }));
  await user.click(await screen.findByRole("tab", { name: "Scenes" }));
  expect(scenes()[1]).toBe("The clearing");

  await user.click(screen.getByRole("button", { name: /^Preview/ }));
  await user.click(screen.getByRole("menuitem", { name: "Start again" }));
  await user.click(screen.getByRole("button", { name: "Start again" }));
  await waitFor(() => expect(scenes()[2]).toBe("The clearing"));
});

test("a players' screen alone says what is missing, without opening the campaign", async () => {
  await renderPage("#/players/sample-screen");
  const link = await screen.findByRole("link", { name: "Open the GM screen" });
  expect(link.getAttribute("target")).toBe("_blank");
  expect(screen.getByRole("note").textContent).toContain("Preview");
  expect(screen.queryByText(/not saved/)).toBeNull();
  expect(isGmOpen).toBe(false);
});

test.each(["#/campaigns/sample", "#/players/sample-screen"])(
  "%s says that an old browser is not supported",
  async (hash) => {
    Reflect.deleteProperty(navigator, "locks");
    await renderPage(hash);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "This browser is not supported",
    );
    expect(screen.queryByText(/Something went wrong/)).toBeNull();
    expect(screen.getByRole("link", { name: "Start page" })).toBeTruthy();
  },
);
