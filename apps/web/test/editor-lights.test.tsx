// @vitest-environment jsdom
import type { Point, Scene } from "@lucerna/schema";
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
import { createMapView, type MapDragEvent, type MapShape, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts"; // prettier-ignore

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

let options: MapViewOptions | undefined;
const update = vi.fn<MapView["update"]>();
const drawn = new Map<string, readonly MapShape[]>();

beforeEach(() => {
  drawn.clear();
  vi.mocked(createMapView).mockImplementation((container, given) => {
    options = given;
    const canvas = document.createElement("canvas");
    container.append(canvas);
    return Promise.resolve({
      canvas,
      update,
      centerOn: vi.fn(),
      holdPan: vi.fn(),
      cancelDrag: vi.fn(() => false),
      draw: (owner: string, shapes: readonly MapShape[]) => void drawn.set(owner, shapes),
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

const ROOM: Point[] = [[70, 70], [350, 70], [350, 350], [70, 350], [70, 70]]; // prettier-ignore
const SQUARE: Point[] = [[70, 70], [350, 70], [350, 350], [70, 350]]; // prettier-ignore
const torch = (id: string, position: Point) => ({ id, position, bright: 4, dim: 4, color: "#ff9a3c" }); // prettier-ignore
const indoor = (id: string, polygon: Point[]) => ({ id, type: "indoor" as const, polygon });

async function openEditor(given: Partial<Scene> = {}) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  const old = table?.scenes[0];
  if (!table || !old) throw new Error("There is no scene");
  const scene: Scene = {
    ...old,
    grid: { size: 70, offsetX: 0, offsetY: 0 },
    ambientLight: "day",
    walls: [],
    openings: [],
    lights: [],
    zones: [],
    ...given,
  };
  data.tables = [{ ...table, scene, scenes: [scene] }];
  window.history.replaceState(null, "", "/#/campaigns/sample");
  saveLanguage("en");
  render(
    <StrictMode>
      <I18nextProvider i18n={createI18n("en")}>
        <App backend={createMemoryBackend(data)} />
      </I18nextProvider>
    </StrictMode>,
  );
  await waitFor(() => expect(update).toHaveBeenCalled());
  const user = userEvent.setup();
  await user.keyboard("d");
  await screen.findByText(/^Editing the map: /);
  const current = () => {
    const scene = data.tables[0]?.scenes[0];
    if (!scene) throw new Error("There is no scene");
    return scene;
  };
  const expectScene = (expected: object) => waitFor(() => expect(current()).toMatchObject(expected)); // prettier-ignore
  const undo = () => user.keyboard("{Control>}z{/Control}");
  return { user, current, expectScene, undo };
}

const keys = { shiftKey: false, altKey: false, ctrlKey: false };
const click = (position: Point, held: Partial<typeof keys> = {}) =>
  act(() => options?.onClick?.({ tokenId: null, square: null, position, source: new MouseEvent("click", held) })); // prettier-ignore
const dragEvent = (phase: MapDragEvent["phase"], start: Point, position: Point) =>
  act(() => void options?.onDrag?.({ phase, start, position, pointerType: "mouse", ...keys }));
const drag = (from: Point, to: Point) => {
  dragEvent("start", from, from);
  dragEvent("move", from, to);
  dragEvent("end", from, to);
};
/** What the map draws now, also before it is saved. */
const light = () => update.mock.lastCall?.[0].light;

test("one click places a torch, which is moved, resized, copied and deleted in the same tool", async () => {
  const { user, current, expectScene, undo } = await openEditor();
  await user.keyboard("5");
  click([100, 110]);
  await expectScene({ lights: [{ position: [105, 105], bright: 4, dim: 4 }] });
  drag([105, 105], [305, 312]);
  await expectScene({ lights: [{ position: [315, 315] }] });
  // The circle of the bright light, from below the light.
  drag([315, 595], [315, 455]);
  await expectScene({ lights: [{ bright: 2, dim: 6 }] });
  expect(screen.getByText("2 squares (3 m)")).toBeTruthy();
  await user.keyboard("{Control>}d{/Control}");
  await expectScene({ lights: [{}, { position: [385, 315], bright: 2, dim: 6 }] });
  // A click near the circle of a selected light is for another light.
  click([385, 460]);
  await waitFor(() => expect(current().lights).toHaveLength(3));
  await user.keyboard("{Control>}a{/Control}{Delete}");
  await expectScene({ lights: [] });
  for (let count = 0; count < 6; count++) await undo();
  await expectScene({ lights: [] });
  for (let count = 0; count < 5; count++) await user.keyboard("{Control>}y{/Control}");
  await waitFor(() => expect(current().lights).toHaveLength(3));
});

test("presets, radii and colors change the selected lights, or the next one", async () => {
  const { user, current, expectScene, undo } = await openEditor({ ambientLight: "night" });
  await user.keyboard("5");
  await user.click(screen.getByRole("button", { name: "Lantern" }));
  click([105, 105]);
  await expectScene({ lights: [{ bright: 6, dim: 6 }] });
  click([105, 105]);
  await user.keyboard("t");
  await expectScene({ lights: [{ bright: 4, dim: 4, color: "#8fc4ff" }] });
  click([455, 455]);
  click([105, 105], { shiftKey: true });
  const bright = screen.getByLabelText("Bright light (squares)");
  await user.clear(bright);
  await user.type(bright, "12");
  // Seen while it is typed, and saved as one step.
  const reached = () => light()?.lights.map(({ bright }) => Math.max(...bright.polygon.map(([x]) => x - bright.center[0]))); // prettier-ignore
  expect(Math.round(reached()?.[0] ?? 0)).toBe(12 * 70);
  expect(current().lights.map((light) => light.bright)).toEqual([4, 4]);
  await user.keyboard("{Enter}");
  await expectScene({ lights: [{ bright: 12 }, { bright: 12 }] });
  const color = screen.getByLabelText("Any color");
  fireEvent.input(color, { target: { value: "#00ff00" } });
  expect(light()?.lights[0]?.color).toBe("#00ff00");
  expect(current().lights[0]?.color).toBe("#8fc4ff");
  fireEvent.change(color);
  await expectScene({ lights: [{ color: "#00ff00" }, { color: "#00ff00" }] });
  await undo();
  await undo();
  await expectScene({ lights: [{ bright: 4, color: "#8fc4ff" }, { bright: 4 }] });
});

test("what is chosen after placing a light is for the next one, and not for that one", async () => {
  const { user, current, expectScene, undo } = await openEditor();
  await user.keyboard("5");
  click([105, 105]);
  await expectScene({ lights: [{ bright: 4, dim: 4 }] });
  await user.click(screen.getByRole("button", { name: "Lantern" }));
  click([245, 245]);
  await user.keyboard("t");
  click([385, 385]);
  const bright = screen.getByLabelText("Bright light (squares)");
  const before = light();
  await user.clear(bright);
  await user.type(bright, "2");
  expect(light()).toEqual(before);
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("button", { name: "Violet" }));
  click([525, 525]);
  const expected = [
    { bright: 4, dim: 4, color: "#ff9a3c" },
    { bright: 6, dim: 6, color: "#ffd08a" },
    { bright: 4, dim: 4, color: "#8fc4ff" },
    { bright: 2, dim: 4, color: "#b98cff" },
  ];
  await expectScene({ lights: expected });
  // One step for each light, and no other.
  for (let count = 0; count < 4; count++) await undo();
  await waitFor(() => expect(current().lights).toEqual([]));
  // Once it is moved, it is the one to change.
  click([105, 105]);
  drag([105, 105], [245, 245]);
  await user.click(screen.getByRole("button", { name: "Candle" }));
  await expectScene({ lights: [{ position: [245, 245], bright: 1, dim: 1 }] });
});

test("the light follows a drag, and nothing is saved before its end", async () => {
  const { user, current } = await openEditor({ ambientLight: "night", lights: [torch("a", [105, 105]), torch("b", [455, 455])] }); // prettier-ignore
  const other = light()?.lights[1];
  expect(other).toBeTruthy();
  await user.keyboard("5");
  dragEvent("start", [105, 105], [105, 105]);
  dragEvent("move", [105, 105], [245, 245]);
  expect(light()?.lights[0]?.bright.center).toEqual([245, 245]);
  expect(light()?.lights[1]).toBe(other);
  expect(current().lights[0]?.position).toEqual([105, 105]);
  dragEvent("cancelled", [105, 105], [245, 245]);
  expect(light()?.lights[0]?.bright.center).toEqual([105, 105]);
});

test("by day the tool says that a light outdoors is not seen", async () => {
  const { user } = await openEditor();
  await user.keyboard("5");
  expect(screen.getByText(/^It is day: a light is only seen/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Night" }));
  await waitFor(() => expect(screen.queryByText(/^It is day/)).toBe(null));
});

test("the ambient light is changed in play, by menu and key, and the editor undoes it", async () => {
  const { user, expectScene, undo } = await openEditor();
  await user.keyboard("v");
  await user.click(screen.getByRole("button", { name: "Light outdoors: Day" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Night" }));
  await expectScene({ ambientLight: "night" });
  await user.keyboard("k");
  await expectScene({ ambientLight: "day" });
  await user.keyboard("d");
  await undo();
  await expectScene({ ambientLight: "night" });
  await undo();
  await expectScene({ ambientLight: "day" });
});

test("a zone is drawn with a drag or corner by corner, and is seen at once", async () => {
  const { user, current, expectScene, undo } = await openEditor();
  await user.keyboard("6");
  dragEvent("start", [70, 70], [70, 70]);
  dragEvent("move", [70, 70], [350, 350]);
  expect(light()?.indoor).toHaveLength(1);
  expect(current().zones).toEqual([]);
  dragEvent("end", [70, 70], [350, 350]);
  await expectScene({ zones: [{ type: "indoor", polygon: SQUARE }] });
  const names = () => [...drawn.values()].flat().filter((shape) => shape.kind === "label");
  expect(names()).toMatchObject([{ text: "Indoors" }]);
  for (const point of [
    [420, 420],
    [560, 420],
    [560, 560],
    [420, 420],
  ] as Point[])
    click(point);
  await expectScene({ zones: [{}, { polygon: [[420, 420], [560, 420], [560, 560]] }] }); // prettier-ignore
  await undo();
  await undo();
  await expectScene({ zones: [] });
});

test("a side that would cross is refused while drawing, and the corners stay", async () => {
  const { user, current, expectScene } = await openEditor();
  await user.keyboard("6");
  for (const point of [
    [70, 70],
    [350, 70],
    [350, 350],
    [210, 0],
  ] as Point[])
    click(point);
  expect(screen.getAllByText(/cannot cross or touch itself/)).not.toHaveLength(0);
  click([70, 350]);
  await user.keyboard("{Enter}");
  await expectScene({ zones: [{ polygon: SQUARE }] });
  for (const point of [
    [420, 420],
    [490, 420],
  ] as Point[])
    click(point);
  await user.keyboard("1");
  expect(current().zones).toHaveLength(1);
});

test("a room between walls becomes a zone with one click, and only once", async () => {
  const { user, current, expectScene } = await openEditor({ walls: [{ id: "w", points: ROOM }] });
  await user.keyboard("6t");
  click([500, 500]);
  expect(screen.getAllByText(/There is no room closed by walls/)).not.toHaveLength(0);
  click([200, 200]);
  await waitFor(() => expect(current().zones).toHaveLength(1));
  expect(current().zones[0]?.polygon).toEqual(expect.arrayContaining(SQUARE));
  click([200, 200]);
  expect(screen.getAllByText("This room is already a zone.")).not.toHaveLength(0);
  await expectScene({ zones: [{}] });
  expect(current().zones).toHaveLength(1);
});

test("the corners of a zone are moved, added and removed, and cannot make it cross itself", async () => {
  const { user, current, expectScene, undo } = await openEditor({ zones: [indoor("z", SQUARE)] });
  await user.keyboard("1");
  click([200, 200]);
  expect(screen.getAllByText(/^Indoor zone, 4 corners/)).not.toHaveLength(0);
  drag([350, 350], [420, 420]);
  await expectScene({ zones: [{ polygon: [[70, 70], [350, 70], [420, 420], [70, 350]] }] }); // prettier-ignore
  drag([420, 420], [140, 0]);
  expect(screen.getAllByText(/cannot cross or touch itself/)).not.toHaveLength(0);
  expect(current().zones[0]?.polygon[2]).toEqual([420, 420]);
  click([210, 70]);
  await user.keyboard("c");
  await waitFor(() => expect(current().zones[0]?.polygon).toHaveLength(5));
  expect(current().zones[0]?.polygon[1]).toEqual([210, 70]);
  await user.click(screen.getByRole("button", { name: "Remove the corner" }));
  await waitFor(() => expect(current().zones[0]?.polygon).toHaveLength(4));
  drag([70, 200], [140, 200]);
  await expectScene({ zones: [{ polygon: [[140, 70], [420, 70], [490, 420], [140, 350]] }] }); // prettier-ignore
  for (let count = 0; count < 4; count++) await undo();
  await expectScene({ zones: [{ polygon: SQUARE }] });
  await user.keyboard("{Delete}");
  await expectScene({ zones: [] });
});

test("walls, lights and zones are selected and moved together", async () => {
  const { user, expectScene } = await openEditor({
    walls: [{ id: "w", points: ROOM }],
    lights: [torch("a", [175, 175])],
    zones: [indoor("z", SQUARE)],
  });
  await user.keyboard("1{Control>}a{/Control}");
  const all = "1 wall selected, 1 light selected, 1 indoor zone selected";
  expect(screen.getAllByText(all)).not.toHaveLength(0);
  drag([175, 175], [245, 175]);
  await expectScene({
    walls: [{ points: [[140, 70], [420, 70], [420, 350], [140, 350], [140, 70]] }],
    lights: [{ position: [245, 175] }],
    zones: [{ polygon: [[140, 70], [420, 70], [420, 350], [140, 350]] }],
  }); // prettier-ignore
});

test("lights and zones with the keyboard only", async () => {
  const { user, current, expectScene, undo } = await openEditor({ ambientLight: "night" });
  // The cursor starts in the middle of the view, on a corner of the grid.
  await user.keyboard("5{ArrowRight}{Enter}");
  await expectScene({ lights: [{ position: [420, 350], bright: 4, dim: 4 }] });
  await user.keyboard("{PageDown}{Enter}{ArrowLeft}{Enter}");
  await expectScene({ lights: [{ bright: 3, dim: 5 }] });
  await user.keyboard("{Tab}{Tab}");
  expect(document.activeElement?.closest(".gm-panel")).not.toBe(null);
  await user.keyboard("6{ArrowLeft}{Enter}{ArrowRight}{Enter}{ArrowDown}{Enter}{Enter}");
  await waitFor(() => expect(current().zones).toHaveLength(1));
  const before = current().zones[0]?.polygon;
  await user.keyboard("1{Tab}{Tab}{PageDown}{Enter}{ArrowUp}{Enter}");
  await waitFor(() => expect(current().zones[0]?.polygon).not.toEqual(before));
  for (let count = 0; count < 4; count++) await undo();
  await expectScene({ lights: [], zones: [] });
});

test("a zone ends where the last click was, or on its first corner, and not near them", async () => {
  const { user, current, expectScene } = await openEditor();
  await user.keyboard("6");
  // The corners are 13 pixels apart at the start, and the last one snapped away from its click.
  const clicks: Point[] = [[100, 100], [113, 100], [200, 100], [205, 205]]; // prettier-ignore
  for (const point of clicks) click(point);
  click([196, 222]);
  expect(current().zones).toEqual([]);
  click([198, 225]);
  await waitFor(() => expect(current().zones).toHaveLength(1));
  expect(current().zones[0]?.polygon).toHaveLength(5);
  for (const point of [
    [420, 420],
    [560, 420],
    [560, 560],
    [424, 423],
  ] as Point[])
    click(point);
  await expectScene({ zones: [{}, { polygon: [[420, 420], [560, 420], [560, 560]] }] }); // prettier-ignore
});

test("a zone that cannot be closed yet is kept when the tool changes", async () => {
  const { user, current, expectScene } = await openEditor();
  await user.keyboard("6");
  // The side from the last corner to the first crosses the second one.
  const open: Point[] = [[70, 210], [350, 210], [350, 70], [490, 70], [490, 350], [420, 140]]; // prettier-ignore
  for (const point of open) click(point);
  await user.keyboard("1");
  expect(screen.getByText(/^The zone is not finished yet/)).toBeTruthy();
  expect(current().zones).toEqual([]);
  await user.keyboard("vd6");
  await user.keyboard("{Backspace}{Enter}");
  await expectScene({ zones: [{ polygon: open.slice(0, 5) }] });
  await user.keyboard("16{Enter}1");
  expect(current().zones).toHaveLength(1);
});

const CROSSING: Point[] = [[70, 210], [350, 210], [350, 70], [490, 70], [490, 350], [420, 140]]; // prettier-ignore

test.each(["tt", "tttt", "t56", "t5656", "t6t", "1656", "t1vd6", "t{Escape}{Backspace}{Enter}t", "t5t6tt"])(
  "an unfinished zone is still there after %s",
  async (keys) => {
    const { user, current, expectScene } = await openEditor();
    await user.keyboard("6");
    for (const point of CROSSING) click(point);
    await user.keyboard(keys);
    expect(current().zones).toEqual([]);
    await user.keyboard("{Backspace}{Enter}");
    await expectScene({ zones: [{ polygon: CROSSING.slice(0, 5) }] });
    // Once saved it does not come back.
    await user.keyboard("tt{Enter}t56{Enter}1");
    expect(current().zones).toHaveLength(1);
  },
); // prettier-ignore

test("a room filled meanwhile leaves the unfinished zone, and its corners come off as before", async () => {
  const room: Point[] = [[500, 500], [600, 500], [600, 600], [500, 600], [500, 500]]; // prettier-ignore
  const { user, current, expectScene } = await openEditor({ walls: [{ id: "w", points: room }] });
  await user.keyboard("6");
  for (const point of CROSSING) click(point);
  await user.keyboard("t");
  click([550, 550]);
  await waitFor(() => expect(current().zones).toHaveLength(1));
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(current().zones).toHaveLength(0));
  await user.keyboard("t{Control>}z{/Control}{Enter}");
  await expectScene({ zones: [{ polygon: CROSSING.slice(0, 5) }] });
});

test("two lights dragged together stay off the walls", async () => {
  const { user, current } = await openEditor({
    walls: [{ id: "w", points: [[350, 0], [350, 700]] }],
    lights: [torch("a", [105, 105]), torch("b", [245, 245])],
  }); // prettier-ignore
  await user.keyboard("5{Control>}a{/Control}");
  drag([105, 105], [210, 105]);
  await waitFor(() => expect(current().lights[0]?.position[0]).toBeGreaterThan(200));
  expect(Math.abs((current().lights[1]?.position[0] ?? 350) - 350)).toBeGreaterThan(6.9);
});
