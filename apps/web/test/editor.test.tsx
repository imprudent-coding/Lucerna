// @vitest-environment jsdom
import type { Point, Scene } from "@lucerna/schema";
import { makeStep, moveCorner } from "@lucerna/table";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
      markTokens: vi.fn<MapView["markTokens"]>(),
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
async function openEditor(walls: Point[][] = [], given: Scene["openings"] = []) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  const old = table?.scenes[0];
  if (!table || !old) throw new Error("There is no scene");
  const scene: Scene = {
    ...old,
    grid: { size: 70, offsetX: 0, offsetY: 0 },
    walls: walls.map((points, index) => ({ id: `w${index}`, points })),
    openings: given,
    lights: [],
    zones: [],
  };
  data.tables = [{ ...table, scene, scenes: [scene] }];
  const memory = createMemoryBackend(data);
  const refusing = { isOn: false };
  const backend: typeof memory = {
    ...memory,
    openGmTable: (id) => {
      const table = memory.openGmTable(id);
      const error = { code: "not_applicable", params: { reason: "changed_elsewhere" } } as const;
      return Object.assign(Object.create(table) as typeof table, {
        send: (command: Parameters<typeof table.send>[0]) =>
          refusing.isOn ? Promise.resolve({ ok: false, error }) : table.send(command),
      });
    },
  };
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
  const openings = () => current()?.openings;
  return { user, data, backend, refusing, openings, points, expectWalls: (expected: Point[][]) => waitFor(() => expect(points()).toEqual(expected)) }; // prettier-ignore
}

const keys = { shiftKey: false, altKey: false, ctrlKey: false };
const click = (position: Point, held: Partial<typeof keys> = {}, pointerType = "mouse") =>
  act(() => options?.onClick?.({ tokenId: null, square: null, position, source: Object.assign(new MouseEvent("click", held), { pointerType }) })); // prettier-ignore
/** A click that does not make a double click with the last one. */
const clickLater = (position: Point) => {
  const source = Object.assign(new MouseEvent("click"), { pointerType: "mouse" });
  Object.defineProperty(source, "timeStamp", { value: source.timeStamp + 600 });
  act(() => options?.onClick?.({ tokenId: null, square: null, position, source }));
};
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

test("select all never selects the text of the page, except in a field", async () => {
  const { user } = await openEditor();
  const isLeft = (target: Element = document.body) => fireEvent.keyDown(target, { key: "a", ctrlKey: true }); // prettier-ignore
  for (const tool of ["2", "3", "1", "6"]) {
    await user.keyboard(tool);
    expect(isLeft(), tool).toBe(false);
  }
  await user.keyboard("v");
  expect(isLeft()).toBe(false);
  expect(isLeft(screen.getByRole("button", { name: "Side panel" }))).toBe(false);
  const field = document.createElement("input");
  document.body.append(field);
  expect(isLeft(field)).toBe(true);
  field.type = "radio";
  expect(isLeft(field)).toBe(false);
  field.remove();
});

test("a wall left open on a scene deleted in another window gives no error", async () => {
  const { user, data, backend } = await openEditor();
  await user.keyboard("2");
  click([70, 70]);
  clickLater([350, 70]);
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
  await act(() =>
    other.send({ type: "delete_scene", sceneId: data.tables[0]?.scenes[0]?.id ?? "" }),
  );
  expect(await screen.findByText(/^The scene .* has been deleted\.$/)).toBeTruthy();
  expect(screen.queryByText(/Not found/)).toBe(null);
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

const WALL: Point[] = [[70, 70], [490, 70]]; // prettier-ignore
const doorAt = (id: string, x: number, state: "open" | "closed" = "closed"): Scene["openings"][number] => ({ id, type: "door", state, from: [x, 70], to: [x + 70, 70] }); // prettier-ignore
const secretAt = (id: string, x: number): Scene["openings"][number] => ({ id, type: "secret_door", state: "closed", from: [x, 70], to: [x + 70, 70] }); // prettier-ignore
const windowAt = (id: string, x: number): Scene["openings"][number] => ({ id, type: "window", from: [x, 70], to: [x + 70, 70] }); // prettier-ignore

test("one click on a wall puts a door, a secret door or a window there", async () => {
  const { user, openings } = await openEditor([WALL]);
  await user.keyboard("4");
  click([170, 76]);
  await user.keyboard("t");
  click([310, 64]);
  await user.click(screen.getByRole("button", { name: "Window" }));
  await user.keyboard("b");
  click([420, 70]);
  await waitFor(() => expect(openings()).toMatchObject([
    { type: "door", state: "closed", from: [140, 70], to: [210, 70] },
    { type: "secret_door", from: [280, 70], to: [350, 70] },
    { type: "window", from: [350, 70], to: [490, 70] },
  ])); // prettier-ignore
  click([420, 72]);
  expect(screen.getByText("There is already a door or a window here.")).toBeTruthy();
  click([420, 300]);
  expect(screen.getByText("There is no wall here.")).toBeTruthy();
  await user.keyboard("{Control>}zz{/Control}");
  await waitFor(() => expect(openings()).toHaveLength(1));
  await user.keyboard("{Control>}y{/Control}");
  await waitFor(() => expect(openings()).toHaveLength(2));
});

test("a door slides along its wall, is resized by its ends, and changes type and state", async () => {
  const { user, openings, points } = await openEditor([WALL], [doorAt("d", 140)]);
  const before = points();
  drag([175, 72], [248, 200]);
  await waitFor(() => expect(openings()).toMatchObject([{ from: [210, 70], to: [280, 70] }]));
  drag([280, 70], [352, 90]);
  await waitFor(() => expect(openings()).toMatchObject([{ from: [210, 70], to: [350, 70] }]));
  await user.keyboard("o");
  await waitFor(() => expect(openings()).toMatchObject([{ type: "door", state: "open" }]));
  await user.click(screen.getByRole("button", { name: "Secret door" }));
  await waitFor(() => expect(openings()).toMatchObject([{ type: "secret_door", state: "closed" }]));
  await user.keyboard("t");
  await waitFor(() => expect(openings()).toMatchObject([{ type: "window" }]));
  await user.keyboard("{Delete}");
  await waitFor(() => expect(openings()).toEqual([]));
  expect(screen.queryByText(/went away/)).toBe(null);
  await user.keyboard("{Control>}zzzz{/Control}");
  await waitFor(() => expect(openings()).toMatchObject([{ type: "door", state: "closed", to: [350, 70] }])); // prettier-ignore
  expect(points()).toEqual(before);
});

test("walls and openings are selected together, and several doors change at once", async () => {
  const { user, openings, points } = await openEditor([WALL], [doorAt("a", 140), doorAt("b", 280, "open"), windowAt("w", 420)]); // prettier-ignore
  click([175, 70]);
  click([315, 70], { shiftKey: true });
  expect(screen.getAllByText("2 doors or windows selected")).not.toHaveLength(0);
  await user.keyboard("o");
  await waitFor(() => expect(openings()).toMatchObject([{ state: "open" }, { state: "open" }, {}]));
  await user.click(screen.getByRole("button", { name: "Closed door" }));
  await waitFor(() => expect(openings()).toMatchObject([{ state: "closed" }, { state: "closed" }, {}])); // prettier-ignore
  drag([30, 30], [600, 200]);
  expect(screen.getAllByText("1 wall selected, 3 doors or windows selected")).not.toHaveLength(0);
  drag([175, 70], [175, 140]);
  await waitFor(() => expect(points()).toEqual([[[70, 140], [490, 140]]])); // prettier-ignore
  expect(openings()).toMatchObject([{ from: [140, 140] }, { from: [280, 140] }, { from: [420, 140] }]); // prettier-ignore
  await user.keyboard("{Delete}");
  await waitFor(() => expect([points(), openings()]).toEqual([[], []]));
});

test("doors are put, moved and resized with the keyboard", async () => {
  const { user, openings } = await openEditor([WALL]);
  await user.keyboard("4{ArrowLeft}{ArrowUp}{ArrowUp}{ArrowUp}{ArrowUp}{Shift>}{ArrowRight}{ArrowRight}{/Shift}{Enter}"); // prettier-ignore
  await waitFor(() => expect(openings()).toMatchObject([{ type: "door", from: [280, 70], to: [350, 70] }])); // prettier-ignore
  await user.keyboard("1{Tab}{Tab}{Enter}{ArrowRight}{ArrowRight}{Enter}");
  await waitFor(() => expect(openings()?.[0]?.from[0]).toBeGreaterThan(300));
  const moved = openings()?.[0];
  await user.keyboard("{PageDown}{PageDown}{Enter}{ArrowRight}{Enter}");
  await waitFor(() => expect(openings()?.[0]?.to[0]).toBeGreaterThan(moved?.to[0] ?? 0));
  expect(openings()?.[0]?.from).toEqual(moved?.from);
});

test("in play a click on a door opens it, unless a token is over it", async () => {
  const { user, openings } = await openEditor([WALL], [doorAt("d", 140), windowAt("w", 280)]);
  await user.keyboard("v");
  const clickToken = (tokenId: string) => act(() => options?.onClick?.({ tokenId, square: null, position: [175, 70], source: new MouseEvent("click") })); // prettier-ignore
  clickToken("mira-token");
  click([175, 70], { shiftKey: true });
  click([315, 70]);
  expect(openings()?.[0]).toMatchObject({ state: "closed" });
  clickToken("mira-token");
  const selected = () => update.mock.lastCall?.[0].tokens.filter(({ isSelected }) => isSelected);
  click([175, 76]);
  await waitFor(() => expect(openings()?.[0]).toMatchObject({ state: "open" }));
  expect(selected()).toHaveLength(1);
  // The second click of a double click, and then one that comes later.
  click([176, 76]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(openings()?.[0]).toMatchObject({ state: "open" });
  clickLater([175, 76]);
  await waitFor(() => expect(openings()?.[0]).toMatchObject({ state: "closed" }));
  expect(openings()?.[1]).toEqual(windowAt("w", 280));
});

test("a secret door is revealed from its menu, and is then an ordinary door", async () => {
  const { user, openings } = await openEditor([WALL], [secretAt("s", 140)]);
  await user.keyboard("v");
  click([175, 70]);
  expect(openings()).toEqual([secretAt("s", 140)]);
  await user.click(screen.getByRole("menuitem", { name: "Reveal to the players" }));
  await waitFor(() => expect(openings()).toEqual([doorAt("s", 140)]));
  click([175, 70]);
  await waitFor(() => expect(openings()).toMatchObject([{ state: "open" }]));
});

test("in play O goes through the doors and Enter uses the chosen one, until something else is", async () => {
  const { user, openings } = await openEditor([WALL], [doorAt("b", 350), secretAt("s", 210), doorAt("a", 70)]); // prettier-ignore
  await user.keyboard("vo");
  expect(screen.getByText("1 of 3: Closed door. Enter opens it.")).toBeTruthy();
  await user.keyboard("{Enter}");
  await screen.findByText("1 of 3: Open door. Enter closes it.");
  await waitFor(() => expect(openings()?.[2]).toMatchObject({ state: "open" }));
  await user.keyboard("o{Enter}{Enter}");
  await waitFor(() => expect(openings()?.[1]).toMatchObject({ type: "door", state: "closed" }));
  await user.keyboard("o");
  expect(screen.getByText(/^3 of 3/)).toBeTruthy();
  await user.keyboard("{Shift>}o{/Shift}");
  expect(screen.getByText(/^2 of 3/)).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(screen.queryByText(/of 3/)).toBe(null);
  await user.keyboard("{Enter}");
  expect(openings()?.[1]).toMatchObject({ state: "closed" });
});

test("a door that the server refuses to open goes back, and the editor undoes one that it opened", async () => {
  const { user, openings, refusing } = await openEditor([WALL], [doorAt("d", 140)]);
  await user.keyboard("vo");
  refusing.isOn = true;
  await user.keyboard("{Enter}");
  await screen.findByText(/another window has changed/);
  expect(screen.getByText("1 of 1: Closed door. Enter opens it.")).toBeTruthy();
  expect(openings()).toMatchObject([{ state: "closed" }]);
  refusing.isOn = false;
  await user.keyboard("{Enter}");
  await waitFor(() => expect(openings()).toMatchObject([{ state: "open" }]));
  await user.keyboard("d{Control>}z{/Control}");
  await waitFor(() => expect(openings()).toMatchObject([{ state: "closed" }]));
});

test("undo and redo say which door changed and how it is now", async () => {
  const { user, openings } = await openEditor([WALL], [doorAt("a", 140), secretAt("s", 280)]);
  const status = () => document.querySelector(".editor-status [role=status]")?.textContent;
  await user.keyboard("v");
  click([175, 70]);
  await waitFor(() => expect(openings()?.[0]).toMatchObject({ state: "open" }));
  await user.keyboard("d{Control>}z{/Control}");
  expect(status()).toMatch(/^Undone\. Now: Closed door, 1 square\. From 2 across/);
  await user.keyboard("{Control>}y{/Control}");
  expect(status()).toMatch(/^Done again\. Now: Open door/);
  await user.keyboard("v");
  click([315, 70]);
  await user.click(screen.getByRole("menuitem", { name: "Reveal to the players" }));
  await user.keyboard("d{Control>}z{/Control}");
  expect(status()).toMatch(/^Undone\. Now: Secret door/);
  await user.keyboard("k{Control>}z{/Control}");
  expect(status()).toBe("Undone. Now: Light outdoors: Day");
});
