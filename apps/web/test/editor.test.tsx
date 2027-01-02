// @vitest-environment jsdom
import type { Point, Scene } from "@lucerna/schema";
import { makeStep, moveCorner } from "@lucerna/table";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend } from "../src/backend/memory-backend.ts";
import { createSampleData } from "../src/backend/sample.ts";
import { createI18n } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { createMapView, type MapDragEvent, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts"; // prettier-ignore

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

let options: MapViewOptions | undefined;
let zoom = 1;
const update = vi.fn<MapView["update"]>();

beforeEach(() => {
  zoom = 1;
  vi.mocked(createMapView).mockImplementation((container, given) => {
    options = given;
    const canvas = document.createElement("canvas");
    container.append(canvas);
    return Promise.resolve({
      canvas,
      update,
      fit: vi.fn(),
      panBy: vi.fn(),
      centerOn: vi.fn(),
      holdPan: vi.fn(),
      cancelDrag: vi.fn(() => false),
      draw: vi.fn(),
      setCursor: vi.fn(),
      retryImages: vi.fn(),
      camera: { center: [0, 0], scale: zoom },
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

/** The editor open on a scene with the squares of 70 pixels of the sample, and these walls. */
async function openEditor(walls: Point[][] = [], openings: Scene["openings"] = []) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  const old = table?.scenes[0];
  if (!table || !old) throw new Error("There is no scene");
  const scene: Scene = {
    ...old,
    grid: { size: 70, offsetX: 0, offsetY: 0 },
    walls: walls.map((points, index) => ({ id: `w${index}`, points })),
    openings,
    lights: [],
    zones: [],
  };
  data.tables = [{ ...table, scene, scenes: [scene] }];
  const backend = createMemoryBackend(data);
  window.history.replaceState(null, "", "/#/campaigns/sample");
  saveLanguage("en");
  render(
    <StrictMode>
      <I18nextProvider i18n={createI18n("en")}>
        <App backend={backend} />
      </I18nextProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(update).toHaveBeenCalled());
  const user = userEvent.setup();
  await user.keyboard("d");
  await screen.findByText(/^Editing the map: /);
  const current = () => data.tables[0]?.scenes[0];
  const points = () => current()?.walls.map((wall) => wall.points);
  return { user, data, backend, points, expectWalls: (expected: Point[][]) => waitFor(() => expect(points()).toEqual(expected)) }; // prettier-ignore
}

const keys = { shiftKey: false, altKey: false, ctrlKey: false };
const click = (position: Point, held: Partial<typeof keys> = {}, pointerType = "mouse") =>
  act(() => options?.onClick?.({ tokenId: null, square: null, position, source: Object.assign(new MouseEvent("click", held), { pointerType }) })); // prettier-ignore
const dragEvent = (phase: MapDragEvent["phase"], start: Point, position: Point, held = {}) =>
  options?.onDrag?.({ phase, start, position, pointerType: "mouse", ...keys, ...held });
/** All at once, before React can render between the events. */
const drag = (from: Point, to: Point, held = {}) =>
  act(() => {
    expect(dragEvent("start", from, from, held)).not.toBe(false);
    dragEvent("move", from, to, held);
    dragEvent("end", from, to, held);
  });

test("the pen snaps to the grid, closes on the first corner and sends one wall", async () => {
  const { user, expectWalls } = await openEditor();
  for (const point of [[72, 68], [213, 69], [212, 211], [71, 69]] as Point[]) click(point); // prettier-ignore
  const wall: Point[] = [[70, 70], [210, 70], [210, 210], [70, 70]]; // prettier-ignore
  await expectWalls([wall]);
  await user.keyboard("{Control>}z{/Control}");
  await expectWalls([]);
  await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await expectWalls([wall]);
});

test("a double click ends the wall, Backspace and undo take corners away, Escape leaves the next one", async () => {
  const { user, expectWalls, points } = await openEditor();
  click([70, 70]);
  click([140, 70]);
  click([140, 140]);
  click([210, 140]);
  await user.keyboard("{Backspace}{Control>}z{/Control}");
  expect(points()).toEqual([]);
  click([140, 210]);
  click([140, 210]);
  await expectWalls([[[70, 70], [140, 70], [140, 210]]]); // prettier-ignore
  click([350, 350]);
  await user.keyboard("{Escape}");
  click([420, 350]);
  click([490, 350]);
  await user.keyboard("{Escape}");
  await waitFor(() => expect(points()?.[1]).toEqual([[420, 350], [490, 350]])); // prettier-ignore
});

test("Shift keeps the pen straight, and Alt leaves a corner where it is", async () => {
  const { user, expectWalls } = await openEditor();
  click([70, 70]);
  click([212, 95], { shiftKey: true });
  click([233, 187], { altKey: true });
  await user.keyboard("{Enter}");
  await expectWalls([[[70, 70], [210, 70], [233, 187]]]); // prettier-ignore
});

test("what the pen has drawn is saved also when the GM goes back to play", async () => {
  const { user, expectWalls } = await openEditor();
  click([70, 70]);
  click([140, 70]);
  await user.keyboard("v");
  await expectWalls([[[70, 70], [140, 70]]]); // prettier-ignore
  expect(screen.queryByText(/^Editing the map/)).toBe(null);
});

test("two rooms share a wall, and moving their corner moves the walls joined there", async () => {
  const { user, points } = await openEditor();
  await user.keyboard("3");
  drag([70, 70], [210, 210]);
  await waitFor(() => expect(points()).toHaveLength(4));
  drag([210, 70], [350, 210]);
  await waitFor(() => expect(points()).toHaveLength(7));
  await user.keyboard("1");
  drag([211, 72], [282, 139]);
  const at = (x: number, y: number) => points()?.flat().filter((p) => p[0] === x && p[1] === y).length; // prettier-ignore
  await waitFor(() => expect(at(280, 140)).toBe(3));
  expect(at(210, 70)).toBe(0);
});

test("a drag shows the walls and their light, and sends nothing until its end", async () => {
  const { points } = await openEditor([[[70, 70], [210, 70]]]); // prettier-ignore
  const before = points();
  const litWalls = () => update.mock.lastCall?.[0];
  act(() => void dragEvent("start", [210, 70], [210, 70]));
  const shown = litWalls();
  act(() => void dragEvent("move", [210, 70], [280, 140]));
  expect(litWalls()).not.toBe(shown);
  expect(points()).toEqual(before);
  act(() => void dragEvent("cancelled", [210, 70], [280, 140]));
  expect(points()).toEqual(before);
});

test("select with Shift and a rectangle, join, divide and delete", async () => {
  const { user, expectWalls } = await openEditor([
    [[70, 70], [210, 70]],
    [[210, 70], [210, 210]],
    [[350, 350], [490, 350], [490, 490]],
  ]); // prettier-ignore
  click([140, 71]);
  expect(screen.getByText(/^Wall 1 of 3, 2 corners, 2 squares/)).toBeTruthy();
  click([210, 140], { shiftKey: true });
  await user.keyboard("j");
  await expectWalls([[[70, 70], [210, 70], [210, 210]], [[350, 350], [490, 350], [490, 490]]]); // prettier-ignore
  click([140, 70]);
  await user.click(screen.getByRole("button", { name: "Divide here" }));
  await expectWalls([[[70, 70], [140, 70]], [[350, 350], [490, 350], [490, 490]], [[140, 70], [210, 70], [210, 210]]]); // prettier-ignore
  click([490, 420]);
  await user.keyboard("x");
  await waitFor(() => expect(screen.getByText("Segment deleted.")).toBeTruthy());
  drag([30, 30], [300, 300]);
  await user.keyboard("{Delete}");
  await expectWalls([[[350, 350], [490, 350]]]); // prettier-ignore
});

test("everything can be done with the keyboard", async () => {
  const { user, expectWalls } = await openEditor();
  // From the middle of the view.
  await user.keyboard(
    "{ArrowRight}{Enter}{ArrowRight}{ArrowRight}{Enter}{ArrowDown}{Enter}{Enter}",
  );
  await expectWalls([[[420, 350], [560, 350], [560, 420]]]); // prettier-ignore
  await user.keyboard("1{Tab}");
  expect(
    screen.getByText(/^Wall 1 of 1, 3 corners, 3 squares\. From 6 across, 5 down/),
  ).toBeTruthy();
  await user.keyboard("{PageDown}{PageDown}{Enter}{ArrowUp}{Enter}");
  await expectWalls([[[420, 350], [560, 280], [560, 420]]]); // prettier-ignore
  await user.keyboard("{Tab}");
  expect(document.activeElement?.closest(".gm-panel")).not.toBe(null);
  // One side is already there.
  await user.keyboard("3{Enter}{ArrowRight}{ArrowDown}{Enter}1{Control>}a{/Control}");
  await waitFor(() => expect(screen.getAllByText("4 walls selected")).not.toHaveLength(0));
  await user.keyboard("{Delete}");
  await expectWalls([]);
});

test("play stands still: no token moves and no key changes what the players see", async () => {
  const { user, data } = await openEditor();
  const before = data.tables[0];
  expect(update.mock.lastCall?.[0].tokens.some(({ isDraggable }) => isDraggable)).toBe(false);
  await user.keyboard("{ArrowLeft}swhut");
  expect(data.tables[0]).toBe(before);
  await user.keyboard("v");
  expect(update.mock.lastCall?.[0].tokens.every(({ isDraggable }) => isDraggable)).toBe(true);
});

test("clicks near the last and the first corner are other corners, and end nothing", async () => {
  const { user, expectWalls, points } = await openEditor();
  // At 8 to 9 pixels of the page from the last one, and at 10 from the first one.
  const clicks: Point[] = [[47, 50], [56, 50], [57, 59], [49, 60]]; // prettier-ignore
  for (const point of clicks) click(point);
  expect(points()).toEqual([]);
  await user.keyboard("{Enter}");
  await expectWalls([clicks]);
});

test("near a point of the grid the next corner does not go back on the last one", async () => {
  const { user, expectWalls } = await openEditor();
  click([72, 70]);
  click([79, 75]);
  await user.keyboard("{Enter}");
  await expectWalls([[[70, 70], [79, 75]]]); // prettier-ignore
});

test("a double click ends the wall also where the corner snapped away from it", async () => {
  const { expectWalls } = await openEditor();
  click([70, 70]);
  click([149, 77]);
  click([149, 77]);
  await expectWalls([[[70, 70], [140, 70]]]); // prettier-ignore
});

test("while a wall is dragged the keys do not change it", async () => {
  const { user, expectWalls, points } = await openEditor([[[70, 70], [210, 70]], [[210, 70], [210, 210]]]); // prettier-ignore
  const before = points();
  click([140, 70]);
  act(() => void dragEvent("start", [140, 70], [140, 70]));
  act(() => void dragEvent("move", [140, 70], [140, 140]));
  await user.keyboard("{Delete}xcj{Control>}a{/Control}j");
  expect(points()).toEqual(before);
  act(() => void dragEvent("end", [140, 70], [140, 140]));
  await expectWalls([[[70, 140], [210, 140]], [[210, 140], [210, 210]]]); // prettier-ignore
  expect(screen.queryByText(/another window/)).toBe(null);
});

test("after a refusal the status does not say that it was done", async () => {
  const { user, backend, expectWalls } = await openEditor();
  const status = () => document.querySelector(".editor-status [role=status]")?.textContent;
  click([70, 70]);
  await user.keyboard("{Escape}");
  expect(status()).toBe("Cancelled.");
  click([70, 70]);
  click([140, 70]);
  await user.keyboard("{Enter}");
  await expectWalls([[[70, 70], [140, 70]]]); // prettier-ignore
  const other = backend.openGmTable("sample");
  const stop = other.subscribe(() => undefined);
  await waitFor(() => expect(other.getSnapshot().connection).toBe("connected"));
  const scene = other.getSnapshot().content?.scenes[0];
  const step = scene && makeStep(scene, moveCorner(scene, [140, 70], [210, 70]));
  if (!step) throw new Error("There is no step");
  await act(async () => void (await other.send(step.edit)));
  await user.keyboard("{Control>}z{/Control}");
  await screen.findByText(/another window has changed/);
  expect(status()).toBe("");
  stop();
});

test("the GM is told of the doors that go away with a wall", async () => {
  const door = { id: "d", type: "door", state: "closed", from: [100, 70], to: [170, 70] } as const;
  const { user, data } = await openEditor([[[70, 70], [210, 70]]], [{ ...door, from: [...door.from], to: [...door.to] }]); // prettier-ignore
  click([80, 70]);
  await user.keyboard("{Delete}");
  expect(await screen.findByText(/^1 door or window went away/)).toBeTruthy();
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(data.tables[0]?.scenes[0]?.openings).toHaveLength(1));
  expect(screen.queryByText(/went away/)).toBe(null);
});

// The places of the clicks against the grid change along the line, so each case meets many snaps.
const spacings = { mouse: [13, 18, 24], touch: [20, 26, 32] };
test.each(
  (["mouse", "touch"] as const).flatMap((type) =>
    [0.49, 0.66, 0.89, 1.2, 2, 4].flatMap((scale) =>
      spacings[type].map((spacing) => ({ type, scale, spacing })),
    ),
  ),
)(
  "$type at zoom $scale: corners $spacing px apart are one wall, until a double click",
  async ({ type, scale, spacing }) => {
    zoom = scale;
    const { points } = await openEditor();
    const step = spacing / scale;
    const line = Array.from({ length: 20 }, (_, i): Point => [
      100 + i * step * Math.cos(0.4),
      100 + i * step * Math.sin(0.4),
    ]);
    for (const point of line) click(point, {}, type);
    expect(document.querySelector(".editor-status [role=status]")?.textContent).toMatch(
      /^Corner 20:/,
    );
    expect(points()).toEqual([]);
    const last = line.at(-1) ?? [0, 0];
    // The second click of a hand is not exactly there.
    click([last[0] + 3 / scale, last[1]], {}, type);
    await waitFor(() => expect(points()?.map((wall) => wall.length)).toEqual([20]));
  },
);

test("the next click can be on a corner that snapping took forward", async () => {
  const { user, expectWalls } = await openEditor();
  click([52, 140]);
  click([129, 140]);
  click([142, 140]);
  await user.keyboard("{Enter}");
  await expectWalls([[[52, 140], [140, 140], [142, 140]]]); // prettier-ignore
});
