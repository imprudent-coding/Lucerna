// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { Language } from "@lucerna/schema";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend } from "../src/backend/memory-backend.ts";
import { createSampleData } from "../src/backend/sample.ts";
import { placeLabel } from "../src/gm/tools/measure/label-place.ts";
import { createI18n } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import {
  createMapView,
  type MapDragEvent,
  type MapView,
  type MapViewOptions,
} from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

let options: MapViewOptions | undefined;
const update = vi.fn<MapView["update"]>();
const centerOn = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createMapView).mockImplementation((container, given) => {
    options = given;
    const canvas = document.createElement("canvas");
    container.append(canvas);
    return Promise.resolve({
      canvas,
      update,
      centerOn,
      panBy: vi.fn(),
      holdPan: vi.fn(),
      cancelDrag: vi.fn(() => false),
      draw: vi.fn(),
      setCursor: vi.fn(),
      retryImages: vi.fn(),
      markTokens: vi.fn<MapView["markTokens"]>(),
      camera: { center: [0, 0], scale: 1 },
      visibleRect: { x: 0, y: 0, width: 700, height: 700 },
      toClient: (point: Point) => point,
      dispose: vi.fn(),
    } as unknown as MapView);
  });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

const SIZE = 70;
/** A place in a square, not in its middle. Counted from 0. */
const inSquare = (column: number, row: number): Point => [column * SIZE + 20, row * SIZE + 45];

/** The sample on a grid from the corner, in metres, with the ogre of 2 squares on columns 5 and 6. */
async function open({
  language = "en",
  hasGrid = true,
  size: tokenSize = 2,
}: { language?: Language; hasGrid?: boolean; size?: number } = {}) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  const scene = table?.scenes[0];
  if (!table || !scene) throw new Error("There is no scene");
  const { width, height } = scene.image;
  const size = hasGrid ? SIZE : Math.max(width, height) / 30.7;
  const changed = { ...scene, grid: { size, offsetX: 0, offsetY: 0 } };
  const tokens = table.tokens
    .filter(({ creatureId }) => creatureId === "ogre")
    .map((token) => ({ ...token, sceneId: scene.id, size: tokenSize, position: [(5 + tokenSize / 2) * SIZE, (5 + tokenSize / 2) * SIZE] as [number, number] })); // prettier-ignore
  expect(tokens).toHaveLength(1);
  data.tables = [{ ...table, scene: changed, scenes: [changed], tokens }];
  const memory = createMemoryBackend(data);
  const send = vi.fn();
  const backend: typeof memory = {
    ...memory,
    openGmTable: (id) => {
      const gmTable = memory.openGmTable(id);
      return Object.assign(Object.create(gmTable) as typeof gmTable, { send });
    },
  };
  window.history.replaceState(null, "", "/#/campaigns/sample");
  saveLanguage(language);
  const page = render(
    <I18nextProvider i18n={createI18n(language)}>
      <App backend={backend} />
    </I18nextProvider>,
  );
  await waitFor(() => expect(update).toHaveBeenCalled());
  const user = userEvent.setup();
  await user.keyboard("r");
  const label = () =>
    [...page.container.querySelectorAll(".measure-label span")].map((line) => line.textContent);
  const said = () =>
    [...page.container.querySelectorAll(".scene-map > .visually-hidden[role=status]")].at(-1);
  return { user, send, label, page, said };
}

const keys = { shiftKey: false, altKey: false, ctrlKey: false };
const click = (position: Point) =>
  act(() => options?.onClick?.({ tokenId: null, square: null, position, source: Object.assign(new MouseEvent("click"), { pointerType: "mouse" }) })); // prettier-ignore
const hover = (position: Point) =>
  act(() => options?.onPointerMove?.({ position, pointerType: "mouse", ...keys }));
const dragEvent = (phase: MapDragEvent["phase"], start: Point, position: Point) =>
  options?.onDrag?.({ phase, start, position, pointerType: "mouse", ...keys });
/** All at once, before React can render between the events. */
const drag = (from: Point, to: Point) =>
  act(() => {
    expect(dragEvent("start", from, from)).not.toBe(false);
    dragEvent("move", from, to);
    dragEvent("end", from, to);
  });

test("a drag measures between the middles of squares, stays, and a click adds a leg", async () => {
  const { label, send } = await open();
  drag(inSquare(1, 1), inSquare(4, 2));
  expect(label()).toEqual(["3 squares (4.5 m)"]);
  hover(inSquare(9, 9));
  expect(label()).toEqual(["3 squares (4.5 m)"]);
  click(inSquare(4, 3));
  expect(label()).toEqual(["Last leg: 1 square (1.5 m)", "Total: 4 squares (6 m)"]);
  expect(send).not.toHaveBeenCalled();
});

test("the last leg follows the pointer, and a second click on its end finishes", async () => {
  const { label } = await open();
  click(inSquare(0, 0));
  expect(label()).toEqual([]);
  hover(inSquare(2, 2));
  expect(label()).toEqual(["2 squares (3 m)"]);
  click(inSquare(2, 2));
  hover(inSquare(2, 7));
  expect(label()).toEqual(["Last leg: 5 squares (7.5 m)", "Total: 7 squares (10.5 m)"]);
  // A click with a hand that moves adds a leg too.
  drag(inSquare(2, 6), inSquare(2, 7));
  click(inSquare(2, 7));
  hover(inSquare(9, 9));
  expect(label()).toEqual(["Last leg: 5 squares (7.5 m)", "Total: 7 squares (10.5 m)"]);
  click(inSquare(9, 9));
  expect(label()).toEqual([]);
});

test("it starts from the middle of a token, which does not move", async () => {
  const { label, send } = await open();
  expect(update.mock.lastCall?.[0].tokens.map(({ isDraggable }) => isDraggable)).toEqual([false]);
  // From its left half, but the count starts from its right side.
  drag(inSquare(5, 5), inSquare(8, 5));
  expect(label()).toEqual(["2 squares (3 m)"]);
  drag(inSquare(5, 5), inSquare(4, 5));
  expect(label()).toEqual(["1 square (1.5 m)"]);
  expect(send).not.toHaveBeenCalled();
});

test.each([2, 3])("a token %i squares wide counts from its nearest square, both ways", async (size) => {
  const { label } = await open({ size });
  const [first, last] = size === 2 ? [5, 6] : [5, 7];
  for (const [column, row, text] of [
    [last + 1, last, "1 square (1.5 m)"],
    [last + 3, first, "3 squares (4.5 m)"],
    [first - 1, first - 1, "1 square (1.5 m)"],
  ] as const) {
    // Also from the squares in its corners, which its circle does not fill.
    for (const own of [inSquare(first, first), [first * SIZE + 2, last * SIZE + 68]] as Point[]) {
      drag(own, inSquare(column, row));
      expect(label()).toEqual([text]);
      drag(inSquare(column, row), own);
      expect(label()).toEqual([text]);
    }
  }
  // A path that goes on turns in the square that was clicked.
  drag(inSquare(1, first), inSquare(last, first));
  expect(label()).toEqual(["4 squares (6 m)"]);
  click(inSquare(last + 1, first));
  expect(label()).toEqual(["Last leg: 1 square (1.5 m)", `Total: ${last} squares (${(last * 1.5).toString()} m)`]);
}); // prettier-ignore

test("Space presses the button of the tool, which is over the map", async () => {
  const { user } = await open();
  screen.getByRole("button", { name: "Diagonals as 1, 2, 1, 2" }).focus();
  document.querySelector("canvas")?.dispatchEvent(new PointerEvent("pointermove"));
  await user.keyboard("[Space]");
  screen.getByText("On the diagonal, squares count as one and two in turn.");
});

test("a cancelled drag gives back the measurement before it, and Escape clears it, then leaves", async () => {
  const { label, user, send } = await open();
  drag(inSquare(0, 0), inSquare(3, 0));
  act(() => {
    dragEvent("start", inSquare(5, 5), inSquare(5, 5));
    dragEvent("move", inSquare(5, 5), inSquare(5, 9));
    dragEvent("cancelled", inSquare(5, 5), inSquare(5, 9));
  });
  expect(label()).toEqual(["3 squares (4.5 m)"]);
  await user.keyboard("{Escape}");
  expect(label()).toEqual([]);
  const tool = screen.getByRole("button", { name: "Measure a distance" });
  expect(tool.getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("{Escape}");
  expect(tool.getAttribute("aria-pressed")).toBe("false");
  expect(send).not.toHaveBeenCalled();
});

test("the rule for the diagonals is said, and remembered", async () => {
  const { label, user, page } = await open();
  drag(inSquare(0, 0), inSquare(4, 4));
  expect(label()).toEqual(["4 squares (6 m)"]);
  screen.getByText("Every square counts as one, also on the diagonal.");
  await user.click(screen.getByRole("button", { name: "Diagonals as 1, 2, 1, 2" }));
  expect(label()).toEqual(["6 squares (9 m)"]);
  screen.getByText("On the diagonal, squares count as one and two in turn.");
  page.unmount();
  await open();
  await screen.findByText("On the diagonal, squares count as one and two in turn.");
});

test("with the keys, only a new leg is said to screen readers", async () => {
  const { label, user, said, send } = await open();
  hover(inSquare(1, 1));
  await user.keyboard("{Enter}");
  expect(said()?.textContent).toBe("Start: column 2, row 2.");
  await user.keyboard("{ArrowRight}{ArrowRight}{ArrowDown}");
  expect(label()).toEqual(["2 squares (3 m)"]);
  expect(said()?.textContent).toBe("Start: column 2, row 2.");
  // The pointer is still there, and only the map moved under it.
  hover(inSquare(1, 1));
  expect(label()).toEqual(["2 squares (3 m)"]);
  await user.keyboard("{Enter}{ArrowLeft}{Enter}");
  expect(said()?.textContent).toBe("Last leg: 1 square (1.5 m). Total: 3 squares (4.5 m)");
  await user.keyboard("{Escape}");
  expect(said()?.textContent).toBe("Measurement cleared.");
  expect(send).not.toHaveBeenCalled();
});

test("the arrows stop at the border, and bring the view with them", async () => {
  const { user, label } = await open();
  click(inSquare(1, 1));
  await user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
  expect(label()).toEqual(["1 square (1.5 m)"]);
  expect(centerOn).not.toHaveBeenCalled();
  hover(inSquare(9, 9));
  await user.keyboard("{ArrowRight}");
  expect(centerOn).toHaveBeenCalledWith([10.5 * SIZE, 9.5 * SIZE]);
});

test("in Italian, with its decimals", async () => {
  const { label } = await open({ language: "it" });
  drag(inSquare(0, 0), inSquare(3, 0));
  click(inSquare(4, 0));
  expect(label()).toEqual(["Ultimo tratto: 1 casella (1,5 m)", "Totale: 4 caselle (6 m)"]);
  screen.getByText("Ogni casella vale uno, anche in diagonale.");
});

test("without a grid it does not measure, and says why", async () => {
  const { label, user } = await open({ hasGrid: false });
  screen.getByText(/so distances would be wrong/);
  click(inSquare(1, 1));
  hover(inSquare(4, 1));
  expect(label()).toEqual([]);
  await user.keyboard("{Escape}");
  expect(screen.queryByText(/so distances would be wrong/)).toBe(null);
});

test("the label is always in the map area and never on the pointer", () => {
  const area = { width: 800, height: 500 };
  const label = { width: 220, height: 56 };
  for (let x = -100; x <= 900; x += 25) {
    for (let y = -100; y <= 600; y += 25) {
      for (const [dx, dy] of [
        [0, 0],
        [12, -20],
        [-30, 35],
        [60, 10],
        [0, -70],
        [5, 70],
      ] as const) {
        // prettier-ignore
        for (const isTouch of [false, true]) {
          const at: Point = [
            Math.min(Math.max(x + dx, 0), area.width),
            Math.min(Math.max(y + dy, 0), area.height),
          ];
          const [left, top] = placeLabel([x, y], label, area, { at, isTouch });
          const where = `${x},${y} pointer ${at.join()} label ${left},${top}`;
          expect(left >= 0 && left + label.width <= area.width, where).toBe(true);
          expect(top >= 0 && top + label.height <= area.height, where).toBe(true);
          const isOver = at[0] > left - 10 && at[0] < left + label.width + 10 && at[1] > top - 10 && at[1] < top + label.height + 10; // prettier-ignore
          expect(isOver, where).toBe(false);
        }
      }
    }
  }
});
