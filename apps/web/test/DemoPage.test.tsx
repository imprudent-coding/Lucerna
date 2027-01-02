// @vitest-environment jsdom
import type { Language } from "@lucerna/schema";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import DemoPage from "../src/demo/DemoPage.tsx";
import { createI18n } from "../src/i18n/i18n.ts";
import { createMapRenderer, type MapRenderer } from "../src/rendering/map-renderer.ts";

vi.mock("../src/rendering/map-renderer.ts", () => ({ createMapRenderer: vi.fn() }));

/** Instead of the graphics, which need a browser. */
function createFakeRenderer() {
  const canvas = document.createElement("canvas");
  return {
    canvas,
    resize: vi.fn(),
    setMap: vi.fn<MapRenderer["setMap"]>(),
    setDoors: vi.fn<MapRenderer["setDoors"]>(),
    setLight: vi.fn<MapRenderer["setLight"]>(),
    setSight: vi.fn<MapRenderer["setSight"]>(),
    setTokens: vi.fn<MapRenderer["setTokens"]>(),
    draw: vi.fn(),
    dispose: vi.fn(() => canvas.remove()),
  };
}

let renderers: ReturnType<typeof createFakeRenderer>[] = [];

beforeEach(() => {
  renderers = [];
  vi.mocked(createMapRenderer).mockImplementation(() => {
    const renderer = createFakeRenderer();
    renderers.push(renderer);
    return Promise.resolve(renderer);
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  window.history.replaceState(null, "", "/demo?seed=3");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function renderDemo(language: Language = "en") {
  const page = render(
    <StrictMode>
      <I18nextProvider i18n={createI18n(language)}>
        <DemoPage homeHref="/" />
      </I18nextProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(document.querySelector("canvas")).toBeTruthy(), { timeout: 5_000 });
  const renderer = renderers.at(-1);
  if (!renderer) throw new Error("There is no renderer");
  const tokens = () => renderer.setTokens.mock.lastCall?.[0] ?? [];
  return { page, renderer, tokens, user: userEvent.setup() };
}

test("the demo is at its own address, in both languages", async () => {
  await renderDemo();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Light and vision demo");
  expect(screen.getByText("Map number 3")).toBeTruthy();
  await userEvent.setup().click(screen.getByRole("button", { name: "Italiano" }));
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Demo di luce e visione");
  expect(screen.getByRole("checkbox", { name: "Scurovisione (18 m)" })).toBeTruthy();
  expect(screen.getByRole("checkbox", { name: "Accecato" })).toBeTruthy();
});

test("the arrow keys move the token of the focused character by one square", async () => {
  const { tokens, user } = await renderDemo();
  const before = tokens()[1]?.position ?? [0, 0];
  screen.getByRole("button", { name: "Character 2" }).focus();
  await user.keyboard("{ArrowLeft}{ArrowUp}");
  expect(tokens()[1]).toMatchObject({
    position: [before[0] - 70, before[1] - 70],
    isSelected: true,
  });
  const [column, row] = before.map((coordinate) => Math.floor(coordinate / 70));
  expect(screen.getByText(`Character 2: column ${column}, row ${row}`)).toBeTruthy();
});

test("the controls change the light, the view and the selected character", async () => {
  const { renderer, tokens, user } = await renderDemo();
  await user.click(screen.getByRole("radio", { name: "Twilight" }));
  expect(renderer.setLight.mock.lastCall?.[0].outdoors).toBe("dim");

  await user.click(screen.getByRole("checkbox", { name: "Blinded" }));
  await user.selectOptions(screen.getByRole("combobox", { name: "View" }), "Character 1");
  expect(renderer.setSight.mock.lastCall?.[0]?.sight[0]?.polygon).toEqual([]);
  expect(tokens().map(({ id }) => id)).toEqual(["c1"]);

  await user.selectOptions(screen.getByRole("combobox", { name: "View" }), "Everything");
  expect(renderer.setSight.mock.lastCall?.[0]).toBeNull();
  expect(tokens()).toHaveLength(5);
});

test("a click on a door toggles it, and a drag moves a token", async () => {
  const { renderer, tokens } = await renderDemo();
  const { canvas } = renderer;
  canvas.setPointerCapture = vi.fn();
  // One pixel of the page for each pixel of the map.
  const { width, height } = renderer.setMap.mock.lastCall?.[0] ?? { width: 0, height: 0 };
  vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, width, height));
  const at = (x: number, y: number) => ({ clientX: x, clientY: y, button: 0, pointerId: 1 });

  const doors = renderer.setDoors.mock.lastCall?.[0] ?? [];
  const [door] = doors;
  if (!door) throw new Error("The map has no doors");
  const { ax, ay, bx, by } = door.segment;
  fireEvent.pointerDown(canvas, at((ax + bx) / 2, (ay + by) / 2));
  expect(renderer.setDoors.mock.lastCall?.[0][0]?.isOpen).toBe(!door.isOpen);

  const [x, y] = tokens()[3]?.position ?? [0, 0];
  fireEvent.pointerDown(canvas, at(x + 5, y));
  fireEvent.pointerMove(canvas, at(305, 200));
  fireEvent.lostPointerCapture(canvas, at(305, 200));
  expect(tokens()[3]).toMatchObject({ position: [300, 200], isSelected: true });
  expect(screen.getByText("Character 4: column 5, row 3")).toBeTruthy();
});

test("a new map changes the address", async () => {
  const { renderer, user } = await renderDemo();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  renderer.setMap.mockClear();
  await user.click(screen.getByRole("button", { name: "New map" }));
  expect(window.location.search).toBe("?seed=500000");
  expect(renderer.setMap).toHaveBeenCalledOnce();
});

test("leaving the page frees every renderer", async () => {
  const { page } = await renderDemo();
  page.unmount();
  expect(renderers.length).toBeGreaterThan(0);
  for (const { dispose } of renderers) expect(dispose).toHaveBeenCalledOnce();
});

test("without WebGL the page says so", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(createMapRenderer).mockRejectedValue(new Error("no WebGL"));
  render(
    <I18nextProvider i18n={createI18n("en")}>
      <DemoPage homeHref="/" />
    </I18nextProvider>,
  );
  expect(
    await screen.findByText(/needs a browser with WebGL/, {}, { timeout: 5_000 }),
  ).toBeTruthy();
});
