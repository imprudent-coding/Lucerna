// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { Language, TableState } from "@lucerna/schema";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { CommandInput } from "../src/backend/backend.ts";
import { createMemoryBackend } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import {
  createMapView,
  type FogMarks,
  type MapDragEvent,
  type MapModel,
  type MapView,
  type MapViewOptions,
} from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));

/** One for the map of the GM, and one for the players' screen when the GM looks at it. */
interface Fake {
  readonly options: MapViewOptions;
  model: MapModel | undefined;
  marks: FogMarks | null;
  isGone: boolean;
}
let fakes: Fake[] = [];

beforeEach(() => {
  fakes = [];
  vi.mocked(createMapView).mockImplementation((_, options) => {
    const fake: Fake = { options, model: undefined, marks: null, isGone: false };
    fakes.push(fake);
    const view = {
      canvas: document.createElement("canvas"),
      update: (model: MapModel) => void (fake.model = model),
      markFog: (marks: FogMarks | null) => void (fake.marks = marks),
      dispose: () => void (fake.isGone = true),
      camera: { center: [0, 0], scale: 1 },
      visibleRect: { x: 0, y: 0, width: 1e6, height: 1e6 },
      toClient: (point: Point) => point,
      ...{ draw() {}, setCursor() {}, holdPan() {}, centerOn() {}, retryImages() {} },
      cancelDrag: () => false,
    };
    return Promise.resolve(view as unknown as MapView);
  });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

const last = (isInteractive: boolean) => {
  const fake = fakes.findLast(({ options, isGone }) => !isGone && options.isInteractive === isInteractive); // prettier-ignore
  if (!fake) throw new Error("There is no such map");
  return fake;
};
const gmMap = () => last(true);
const playersMap = () => last(false);

async function start(change: (state: TableState) => void = () => {}, language: Language = "en") {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  if (!table) throw new Error("There is no table");
  change(table);
  const backend = createMemoryBackend(data);
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
  window.history.replaceState(null, "", "/#/campaigns/sample");
  saveLanguage(language);
  const i18n = createI18n(language);
  syncDocument(i18n);
  const open = () =>
    render(
      <StrictMode>
        <I18nextProvider i18n={i18n}>
          <App backend={backend} />
        </I18nextProvider>
      </StrictMode>,
    );
  const page = open();
  await screen.findByRole("heading", { level: 1, name: "The sunken road" });
  await waitFor(() => expect(gmMap().model).toBeDefined());
  const state = () => {
    const { content } = other.getSnapshot();
    if (!content) throw new Error("There is no table");
    return content;
  };
  const command = (input: CommandInput) =>
    act(async () => expect(await other.send(input)).toMatchObject({ ok: true }));
  return { backend, state, players, command, open, page, user: userEvent.setup() };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const notes = () => document.querySelector(".vision-notes")?.textContent ?? "";
const said = () => document.querySelector(".fog-said")?.textContent;
const SCENE = "sample-scene";

const drag = (from: Point, to: Point, end: "end" | "cancelled" | "move" = "end") => {
  const send = (phase: MapDragEvent["phase"], position: Point) =>
    act(() => {
      const keys = { pointerType: "mouse", shiftKey: false, altKey: false, ctrlKey: false } as const; // prettier-ignore
      gmMap().options.onDrag?.({ phase, start: from, position, ...keys });
    });
  send("start", from);
  send("move", to);
  if (end !== "move") send(end, to);
};
const has = (
  mask: Uint8Array | undefined,
  { columns, cellSize }: FogMarks["cells"],
  [x, y]: Point,
) => {
  const cell = Math.floor(y / cellSize) * columns + Math.floor(x / cellSize);
  return (((mask?.[cell >> 3] ?? 0) << (cell & 7)) & 0x80) !== 0;
};
const markAt = (place: Point) => {
  const cells = gmMap().marks?.cells;
  if (!cells) return null;
  if (has(cells.covered, cells, place)) return "covered";
  return has(cells.explored, cells, place) ? "revealed" : null;
};

test("one click or one key changes the mode, which the bar always tells", async () => {
  const { user, state } = await start();
  const bar = screen.getByRole("group", { name: "How much the players see" });
  expect(bar.textContent).toContain("Current turn highlighted");
  await user.click(within(bar).getByRole("button", { name: "Whole party" }));
  expect(state().session.visionMode).toBe("party");
  expect(bar.textContent).toContain("Whole party");
  await user.keyboard("3");
  expect(state().session.visionMode).toBe("active_only");
  expect(await screen.findByText("Players' view: Current turn only.")).toBeTruthy();
  await user.click(within(bar).getByRole("button", { name: "Players' view: Current turn only" }));
  await user.click(screen.getByRole("menuitemradio", { name: /^No fog/ }));
  expect(state().session.visionMode).toBe("everything");
});

test("the keys of the modes do nothing while the map is being edited", async () => {
  const { user, state } = await start();
  await user.keyboard("d");
  await user.keyboard("4");
  expect(state().session.visionMode).toBe("active_highlighted");
});

test("the GM sees the view of the players, the same object by value, and comes back", async () => {
  const { user, players, command } = await start();
  await command({ type: "paint_fog", sceneId: SCENE, action: "cover", shape: { type: "rectangle", area: { x: 0, y: 0, width: 300, height: 300 } } }); // prettier-ignore
  await user.click(button("See what the players see"));
  await waitFor(() => expect(playersMap().model).toBeDefined());
  const view = players.getSnapshot().content;
  if (view?.stage !== "table") throw new Error("There is no table");
  const ids = () => playersMap().model?.tokens.map(({ id }) => id);
  expect(ids()).toEqual(view.scene?.tokens.map(({ id }) => id));
  expect(ids()).not.toContain("shade-token");
  expect(playersMap().model?.fog?.cells?.covered).toBeDefined();
  expect(notes()).toContain("This is the players' screen.");
  await user.keyboard("{Escape}");
  expect(fakes.filter(({ isGone, options }) => !isGone && !options.isInteractive)).toEqual([]);
  // A tool needs the map.
  await user.keyboard("y");
  expect(notes()).not.toBe("");
  await user.keyboard("m");
  expect(notes()).toBe("");
});

test("a frozen screen keeps its picture for the GM too, and goes back to the mode before", async () => {
  const { user, command, state } = await start();
  await user.keyboard("2");
  await user.click(button("Frozen"));
  expect(notes()).toContain("The players' screen is frozen.");
  const before = state().tokens.find(({ id }) => id === "mira-token")?.position;
  await command({ type: "move_tokens", moves: [{ tokenId: "mira-token", position: [35, 35] }] }); // prettier-ignore
  await user.keyboard("y");
  await waitFor(() => expect(playersMap().model).toBeDefined());
  const mira = () => playersMap().model?.tokens.find(({ id }) => id === "mira-token")?.position;
  expect(mira()).toEqual(before);
  expect(state().session.visionMode).toBe("frozen");
  const [unfreeze] = screen.getAllByRole("button", { name: "Unfreeze the screen" });
  if (unfreeze) await user.click(unfreeze);
  expect(state().session.visionMode).toBe("party");
  expect(mira()).toEqual([35, 35]);
});

test("a page opened while the screen is frozen says that it does not have the picture", async () => {
  const { user, page, open } = await start();
  await user.keyboard("5");
  page.unmount();
  open();
  await screen.findByRole("heading", { level: 1, name: "The sunken road" });
  await user.keyboard("y");
  expect(await screen.findByText(/was frozen before this page was opened/)).toBeTruthy();
});

test("after a curtain, a frozen screen says what the players read, and goes back to the mode before", async () => {
  const { user, command, state } = await start();
  await user.keyboard("2");
  await user.keyboard("5");
  await command({ type: "set_curtain", curtain: { lowered: true } });
  expect(notes()).toContain("The players see the curtain");
  await command({ type: "set_curtain", curtain: { lowered: false } });
  expect(notes()).toContain("only a message to wait");
  await user.keyboard("y");
  expect(await screen.findByText("The game will go on in a moment")).toBeTruthy();
  await user.keyboard("5");
  expect(state().session.visionMode).toBe("party");
});

test("the panel of the players says that the screen is frozen", async () => {
  const { user } = await start();
  await user.click(screen.getByRole("tab", { name: "Players" }));
  expect(screen.getByText(/^The players see the whole map/)).toBeTruthy();
  await user.keyboard("5");
  expect(screen.queryByText(/^The players see the whole map/)).toBeNull();
  expect(screen.getByText(/When you unfreeze it, they see the whole map/)).toBeTruthy();
});

test("an undo of the fog of another scene names it", async () => {
  const { user, command } = await start((table) => {
    const [scene] = table.scenes;
    if (scene) table.scenes.push({ ...scene, id: "crypt", name: "Crypt" });
  });
  await user.keyboard("c");
  drag([105, 105], [400, 105]);
  await waitFor(() => expect(said()).toBe("Covered."));
  await command({ type: "paint_fog", sceneId: "crypt", action: "cover", shape: { type: "brush", points: [[90, 90]], radius: 50 } }); // prettier-ignore
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(said()).toBe("Fog of Crypt undone."));
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(said()).toBe("Fog undone."));
});

test("the tokens that the players do not see are marked", async () => {
  const { user, players } = await start();
  const unseen = () => gmMap().model?.tokens.filter(({ isUnseen }) => isUnseen).map(({ id }) => id); // prettier-ignore
  const view = players.getSnapshot().content;
  const seen = view?.stage === "table" ? (view.scene?.tokens.map(({ id }) => id) ?? []) : [];
  expect(unseen()).toContain("shade-token");
  expect(unseen()?.some((id) => seen.includes(id))).toBe(false);
  expect((unseen()?.length ?? 0) + seen.length).toBe(5);
  await user.keyboard("4");
  expect(unseen()).toEqual(["shade-token"]);
});

test("the GM is told when the players see nothing, or what is covered", async () => {
  const { command, user } = await start();
  expect(notes()).toBe("");
  const blind = { type: "condition", condition: "blinded", visibility: "gm_only" } as const;
  await command({ type: "add_marker", creatureIds: ["mira"], marker: blind });
  expect(notes()).toBe("");
  await command({ type: "add_marker", creatureIds: ["tobin"], marker: blind });
  expect(notes()).toContain("Mira and Tobin cannot see");
  await command({ type: "set_tokens_hidden", tokenIds: ["mira-token", "tobin-token"], hidden: true }); // prettier-ignore
  expect(notes()).toContain("No visible character");
  await user.keyboard("4");
  expect(notes()).toBe("");
  await command({ type: "paint_fog", sceneId: SCENE, action: "cover", shape: { type: "brush", points: [[90, 90]], radius: 50 } }); // prettier-ignore
  expect(notes()).toContain("ignores what you covered");
});

test("a stroke is drawn at once, sent at its end, and taken back with the keyboard", async () => {
  const { user, state } = await start();
  await user.keyboard("c");
  drag([105, 105], [400, 105], "move");
  expect(markAt([250, 105])).toBe("covered");
  expect(state().explorations[0]?.covered).toBeUndefined();
  drag([105, 105], [400, 105], "cancelled");
  expect(gmMap().marks).toBeNull();

  drag([105, 105], [400, 105]);
  await waitFor(() => expect(said()).toBe("Covered."));
  expect(state().explorations[0]?.covered).toBeDefined();
  expect(gmMap().marks?.isStrong).toBe(true);
  await user.keyboard("cx");
  drag([200, 0], [300, 300]);
  await waitFor(() => expect(said()).toBe("Revealed."));
  expect([markAt([250, 105]), markAt([150, 105])]).toEqual(["revealed", "covered"]);
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(said()).toBe("Fog undone."));
  expect(markAt([250, 105])).toBe("covered");
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(gmMap().marks).toBeNull());
  expect(button("Undo").getAttribute("aria-disabled")).toBe("true");
});

test("an undo right after a stroke takes back that stroke", async () => {
  const { user, state } = await start();
  await user.keyboard("c");
  drag([105, 105], [200, 105]);
  drag([105, 305], [200, 305]);
  await user.keyboard("{Control>}z{/Control}");
  await waitFor(() => expect(said()).toBe("Fog undone."));
  expect([markAt([150, 105]), markAt([150, 305])]).toEqual(["covered", null]);
  expect(state().lastStep?.command).toBe("paint_fog");
});

test("without the connection a stroke is not left on the map", async () => {
  const { user, backend } = await start();
  await user.keyboard("c");
  act(() => backend.setOnline(false));
  drag([105, 105], [400, 105]);
  await waitFor(() => expect(screen.getByRole("alert").textContent).not.toBe(""));
  await waitFor(() => expect(gmMap().marks).toBeNull());
  expect(said()).toBe("");
});

test("the fog can be painted with the keyboard alone", async () => {
  const { user } = await start();
  await user.keyboard("cx{ArrowRight}{Enter}{ArrowLeft}{ArrowUp}{Enter}");
  await waitFor(() => expect(said()).toBe("Covered."));
  const cells = gmMap().marks?.cells;
  const count = cells?.covered?.reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0); // prettier-ignore
  const side = (gmMap().model?.grid.size ?? 0) / (cells?.cellSize ?? 1);
  expect(Math.sqrt(count ?? 0) / side).toBeCloseTo(2, 0);
});

test("the whole scene is covered, erased, and its explored places forgotten", async () => {
  const { user, state, command } = await start();
  await command({ type: "move_tokens", moves: [{ tokenId: "mira-token", position: [35, 35] }] }); // prettier-ignore
  const seen = () => state().explorations[0]?.seen;
  await user.keyboard("c");
  await user.click(button("Cover all"));
  await waitFor(() => expect(said()).toBe("The whole scene is covered."));
  const before = seen();
  await user.click(button("Forget the explored places"));
  await waitFor(() => expect(said()).toBe("Explored places forgotten."));
  expect(seen()).not.toBe(before);
  await user.click(button("Undo"));
  await waitFor(() => expect(seen()).toBe(before));
  await user.click(button("Erase all the manual fog"));
  await waitFor(() => expect(gmMap().marks).toBeNull());
});

test("in Italian too", async () => {
  const { user } = await start(undefined, "it");
  await user.keyboard("5");
  expect(notes()).toContain("Lo schermo dei giocatori è congelato.");
  await user.keyboard("c");
  expect(screen.getByRole("complementary", { name: "Copri o scopri la mappa" })).toBeTruthy();
});
