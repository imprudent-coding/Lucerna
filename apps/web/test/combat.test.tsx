// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { Language, TableState } from "@lucerna/schema";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { StrictMode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { CommandInput } from "../src/backend/backend.ts";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { describeOrder } from "../src/gm/combat/describe.ts";
import { COMBAT_PARTS, type CombatPart } from "../src/gm/extensions.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { createMapView, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts";

/** What another task adds, in each of the places. */
const PART: CombatPart = {
  id: "probe",
  order: 1,
  Row: ({ creature }) => <i>{`row ${creature.id}`}</i>,
  Turn: ({ creature }) => <i>{`turn ${creature.id}`}</i>,
  Selected: () => <i>{"selected"}</i>,
};
COMBAT_PARTS.push(PART);
vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
const view = {
  canvas: document.createElement("canvas"),
  update: vi.fn<MapView["update"]>(),
  centerOn: vi.fn(),
  panBy: vi.fn(),
  holdPan: vi.fn(),
  cancelDrag: vi.fn(() => false),
  draw: vi.fn<MapView["draw"]>(),
  setCursor: vi.fn(),
  retryImages: vi.fn(),
  markTokens: vi.fn<MapView["markTokens"]>(),
  toClient: (point: Point) => point,
  fromClient: (point: Point) => point,
  camera: { center: [0, 0], scale: 1 },
  visibleRect: { x: 0, y: 0, width: 1e6, height: 1e6 },
  dispose: vi.fn(),
};
let options: MapViewOptions | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  view.visibleRect = { x: 0, y: 0, width: 1e6, height: 1e6 };
  vi.mocked(createMapView).mockImplementation((_, given) => {
    options = given;
    return Promise.resolve(view as unknown as MapView);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

/** Mira and Tobin are characters. Of the monsters, the shade is hidden. */
const ORDER = ["mira", "guard-1", "shade", "tobin", "ogre"];
const inCombat = (data: MemoryData) => {
  const session = data.tables[0]?.session;
  if (!session) throw new Error("There is no session");
  session.visionMode = "everything";
  session.initiative = ORDER.map((creatureId, index) => ({ creatureId, result: 20 - index }));
  session.turn = { round: 1, creatureId: "mira" };
};

async function open({
  change = () => {},
  language = "en",
}: { change?: (data: MemoryData) => void; language?: Language } = {}) {
  // prettier-ignore
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data);
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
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
  await waitFor(() => expect(view.update).toHaveBeenCalled());
  const session = () => {
    const found = data.tables[0]?.session;
    if (!found) throw new Error("There is no session");
    return found;
  };
  const user = userEvent.setup();
  return {
    user,
    backend,
    data,
    session,
    openCombat: () => user.click(screen.getByRole("tab", { name: language === "it" ? "Turni" : "Combat" })), // prettier-ignore
    /** From another window. */
    send: (command: CommandInput) => act(async () => void (await other.send(command))),
    seen: () => {
      const { content } = players.getSnapshot();
      return content?.stage === "table" ? content : null;
    },
  };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const list = () => within(screen.getByRole("list", { name: "Turn order" }));
const shownOrder = () => [...document.querySelectorAll<HTMLElement>(".combat-list > li")].map(({ dataset }) => dataset.creature); // prettier-ignore
const field = (name: string) => screen.getByRole<HTMLInputElement>("textbox", { name: `Initiative of ${name}` }); // prettier-ignore

test("adds all those on the scene, takes the results from the keyboard and rolls for the monsters", async () => {
  const { user, session, openCombat } = await open();
  await openCombat();
  await user.click(button("Add all 5 on the map"));
  expect(shownOrder()).toEqual(["mira", "tobin", "guard-1", "ogre", "shade"]);
  expect(screen.getByRole("heading", { name: "Being prepared" })).toBeTruthy();
  expect(screen.getByText("5 without a result")).toBeTruthy();
  expect(document.activeElement).toBe(field("Mira"));

  await user.keyboard("1x{Enter}");
  expect(field("Mira").getAttribute("aria-invalid")).toBe("true");
  await user.keyboard("{Backspace}2{Enter}");
  await waitFor(() => expect(document.activeElement).toBe(field("Tobin")));
  await user.keyboard("25{Enter}");
  expect(shownOrder().slice(0, 2)).toEqual(["tobin", "mira"]);

  vi.spyOn(Math, "random").mockReturnValue(0.5);
  await user.click(button("Roll for the monsters"));
  expect(session().initiative.map(({ result }) => result)).toEqual([25, 12, 11, 11, 11]);
  expect(screen.getByText("5 creatures, ready")).toBeTruthy();
  // All of them again, in one go.
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  await user.click(button("Options for rolling"));
  await user.click(screen.getByRole("menuitem", { name: "Roll again for all the monsters" }));
  expect(shownOrder()).toEqual(["tobin", "guard-1", "ogre", "shade", "mira"]);
  expect(session().turn).toBeUndefined();
});

test("after the last result Enter does not start the combat by itself", async () => {
  const { user, session, openCombat } = await open({
    change: (data) => {
      inCombat(data);
      const session = data.tables[0]?.session;
      if (!session) return;
      delete session.turn;
      session.initiative = [{ creatureId: "mira", result: null }];
    },
  });
  await openCombat();
  await user.type(field("Mira"), "7{Enter}");
  expect(session().initiative).toEqual([{ creatureId: "mira", result: 7 }]);
  expect(session().turn).toBeUndefined();
  expect(document.activeElement).toBe(button("Start combat"));
  await user.keyboard("{Enter}");
  expect(session().turn).toEqual({ round: 1, creatureId: "mira" });
});

test("adds the selected tokens, and a token from its menu in the middle of the combat", async () => {
  const { user, session, openCombat } = await open({
    change: (data) => {
      inCombat(data);
      data.tables[0]?.session.initiative.splice(1, 2);
    },
  });
  await openCombat();
  await user.click(screen.getByText("Add creatures or roll"));
  act(() => options?.onClick?.({ tokenId: "shade-token", position: [0, 0], square: null, source: new MouseEvent("click") })); // prettier-ignore
  await user.click(button("Add the selected one"));
  expect(shownOrder()).toEqual(["mira", "tobin", "ogre", "shade"]);
  const source = new MouseEvent("contextmenu");
  act(() => options?.onContextMenu?.({ tokenId: "guard-1-token", position: [0, 0], square: null, source })); // prettier-ignore
  await user.click(screen.getByRole("menuitem", { name: "Add to the initiative" }));
  expect(session().initiative.at(-1)).toEqual({ creatureId: "guard-1", result: null });
});

test("passes the turn with the button and the keys, and counts the rounds", async () => {
  const { user, session, openCombat, seen } = await open({ change: inCombat });
  // The keys work with any panel open.
  await user.keyboard("n");
  expect(session().turn?.creatureId).toBe("guard-1");
  await openCombat();
  expect(screen.getByText("turn guard-1")).toBeTruthy();
  const row = () => document.querySelector<HTMLElement>("li[aria-current=step]")?.dataset.creature;
  expect(row()).toBe("guard-1");
  expect(seen()?.turn).toEqual({ round: 1, creatureId: "guard-1" });

  await user.click(button(/^Next turn/));
  expect(row()).toBe("shade");
  expect(seen()?.turn).toEqual({ round: 1, creatureId: "guard-1" });
  expect(JSON.stringify(seen())).not.toContain("shade");
  const warning = "The players do not know about Shade: they still see the turn of Guard 1.";
  expect(document.querySelector(".combat-warning")?.textContent).toBe(warning);
  await user.keyboard("nnn");
  expect(session().turn).toEqual({ round: 2, creatureId: "mira" });
  expect(screen.getByRole("heading", { name: "Round 2" })).toBeTruthy();
  await user.keyboard("b");
  expect(session().turn).toEqual({ round: 1, creatureId: "ogre" });
});

test("a held key passes one turn", async () => {
  const { session } = await open({ change: inCombat });
  await act(async () => {
    fireEvent.keyDown(window, { key: "n" });
    await Promise.resolve();
  });
  await act(async () => {
    for (let i = 0; i < 5; i++) fireEvent.keyDown(window, { key: "n", repeat: true });
    await Promise.resolve();
  });
  expect(session().turn?.creatureId).toBe("guard-1");
});

test("brings the map to the creature only when it is out of view, and never the players' one", async () => {
  const { user, session } = await open({ change: inCombat });
  await user.keyboard("n");
  expect(view.centerOn).not.toHaveBeenCalled();
  view.visibleRect = { x: -10, y: -10, width: 1, height: 1 };
  await user.keyboard("n");
  expect(view.centerOn).toHaveBeenCalledOnce();
  expect(session().framing).toBeUndefined();
  const drawn = view.draw.mock.calls.flatMap(([, shapes]) => shapes.map(({ id }) => id));
  expect(drawn).toContain("ring");
});

test("moves a creature with the keys, and says what that does to the round", async () => {
  const { user, session, openCombat } = await open({ change: inCombat });
  await openCombat();
  button("Move Mira").focus();
  await user.keyboard(" {ArrowDown}{ArrowDown}");
  expect(shownOrder()).toEqual(["guard-1", "shade", "mira", "tobin", "ogre"]);
  expect(session().initiative[0]?.creatureId).toBe("mira");
  const effect = "It is still the turn of Mira. No turn in this round for: Guard 1 and Shade.";
  expect(screen.getByText(`Mira: place 3 of 5. ${effect}`)).toBeTruthy();
  await user.keyboard("{Escape}");
  expect(shownOrder()).toEqual(ORDER);

  await user.keyboard(" {ArrowDown}{ArrowDown} ");
  expect(session().initiative.map(({ creatureId }) => creatureId)).toEqual(["guard-1", "shade", "mira", "tobin", "ogre"]); // prettier-ignore
  const message = within(screen.getByText(effect).closest<HTMLElement>(".notification") ?? document.body); // prettier-ignore
  await user.click(message.getByRole("button", { name: "Undo" }));
  expect(shownOrder()).toEqual(ORDER);
  expect(screen.queryByText(effect)).toBeNull();
});

test("moves a creature by dragging, and Escape puts it back", async () => {
  const { session, openCombat } = await open({ change: inCombat });
  await openCombat();
  // jsdom has no layout: each row is 40 pixels high.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const index = [...(this.parentElement?.children ?? [])].indexOf(this);
    return this.matches(".combat-list > li") ? new DOMRect(0, index * 40, 300, 40) : new DOMRect(0, -500, 300, 2000); // prettier-ignore
  });
  const drag = (y: number) => {
    fireEvent.pointerDown(button("Move Ogre"), { button: 0, clientY: 180 });
    fireEvent(window, new MouseEvent("pointermove", { clientY: y }));
  };
  drag(50);
  expect(shownOrder()).toEqual(["mira", "ogre", "guard-1", "shade", "tobin"]);
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent(window, new MouseEvent("pointerup"));
  expect(shownOrder()).toEqual(ORDER);
  drag(50);
  await act(async () => {
    fireEvent(window, new MouseEvent("pointerup"));
    await Promise.resolve();
  });
  await waitFor(() => expect(session().initiative[1]?.creatureId).toBe("ogre"));
  expect(shownOrder()).toEqual(["mira", "ogre", "guard-1", "shade", "tobin"]);
});

test("removes a creature, ends the combat and undoes each step by its name", async () => {
  const { user, session, openCombat } = await open({ change: inCombat });
  await openCombat();
  await user.click(button("Remove Guard 1 from the initiative"));
  expect(shownOrder()).toEqual(["mira", "shade", "tobin", "ogre"]);
  expect(document.activeElement).toBe(button("Remove Shade from the initiative"));
  await user.click(button("End combat"));
  expect(session()).toMatchObject({ initiative: [] });
  expect(screen.getByText("Combat has ended.")).toBeTruthy();
  await user.click(button("Undo: end of combat"));
  expect(session().turn).toEqual({ round: 1, creatureId: "mira" });
  expect(button("Undo: Guard 1 removed")).toBeTruthy();
  await user.keyboard("{Control>}z{/Control}");
  expect(shownOrder()).toEqual(ORDER);
  expect(screen.queryByRole("button", { name: /^Undo/ })).toBeNull();
});

test("keeps the news until they are dismissed, also without the panel", async () => {
  const { user, openCombat, send } = await open({ change: inCombat });
  const marker = { type: "concentration", visibility: "everyone", roundsLeft: 1, countsAt: "start" } as const; // prettier-ignore
  await send({ type: "add_marker", creatureIds: ["guard-1"], marker });
  await send({ type: "add_marker", creatureIds: ["mira"], marker: { type: "concentration", visibility: "everyone" } }); // prettier-ignore
  await send({ type: "apply_damage", creatureIds: ["mira"], amount: 2 });
  await user.keyboard("n");
  const check = "Mira: Constitution saving throw, DC 10, to keep concentration.";
  const expired = "Guard 1: Concentration has ended.";
  const news = () => within(screen.getByRole("list", { name: "To know" })).getAllByRole("listitem").map((item) => item.textContent); // prettier-ignore
  expect(news()).toEqual([check, expired]);
  await openCombat();
  expect(news()).toEqual([check, expired]);
  await user.keyboard("n");
  await user.click(button(`Dismiss: ${check}`));
  expect(news()).toEqual([expired]);
  await user.click(button(`Dismiss: ${expired}`));
  expect(screen.queryByRole("list", { name: "To know" })).toBeNull();
});

test("follows another window, and keeps what was typed if it is refused", async () => {
  const { user, backend, session, openCombat, send } = await open({ change: inCombat });
  await openCombat();
  await user.type(field("Tobin"), "3");
  await send({ type: "next_turn", from: { round: 1, creatureId: "mira" } });
  await send({ type: "set_initiative", results: [{ creatureId: "ogre", result: 30 }] });
  expect(shownOrder()[0]).toBe("ogre");
  // All selected when the field took the focus, then typed over.
  expect(field("Tobin").value).toContain("3");
  const typed = field("Tobin").value;
  act(() => backend.setOnline(false));
  await user.keyboard("{Enter}");
  expect(screen.getByText(/The server does not answer/)).toBeTruthy();
  expect(field("Tobin").value).toBe(typed);
  await user.click(button(/^Next turn/));
  expect(session().turn?.creatureId).toBe("guard-1");
  act(() => backend.setOnline(true));
  await user.click(field("Tobin"));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(session().initiative.find(({ creatureId }) => creatureId === "tobin")?.result).toBe(Number(typed))); // prettier-ignore
});

test("has a place for the other parts in each row, for the turn and for the selection", async () => {
  const { openCombat } = await open({ change: inCombat });
  await openCombat();
  for (const id of ORDER) expect(list().getByText(`row ${id}`)).toBeTruthy();
  expect(screen.getByText("turn mira")).toBeTruthy();
  expect(screen.getByText("selected")).toBeTruthy();
});

test("the screen of the players has the order without the hidden creature", async () => {
  await open({ change: inCombat });
  act(() => {
    window.location.hash = `#/players/${SAMPLE_PLAYERS_KEY}`;
    fireEvent(window, new HashChangeEvent("hashchange"));
  });
  await screen.findByRole("heading", { name: "Round 1" });
  const names = [...document.querySelectorAll(".turn-order-name")].map((name) => name.textContent);
  expect(names).toEqual(["Mira", "Guard 1", "Tobin", "Ogre"]);
  expect(document.body.textContent).not.toContain("Shade");
});

test("is in Italian too", async () => {
  const { openCombat } = await open({ change: inCombat, language: "it" });
  await openCombat();
  expect(button(/^Turno successivo/)).toBeTruthy();
  expect(button("Termina il combattimento")).toBeTruthy();
});

const undoKey = "{Control>}z{/Control}";

test("the undo key takes back the last result, and never empties a field that was left", async () => {
  const { user, session, openCombat } = await open();
  const results = () => session().initiative.map(({ creatureId, result }) => [creatureId, result]);
  await openCombat();
  await user.click(button("Add all 5 on the map"));
  await user.keyboard("12{Enter}");
  await waitFor(() => expect(document.activeElement).toBe(field("Tobin")));
  await user.keyboard("18{Enter}");
  await user.keyboard(undoKey);
  await waitFor(() => expect(results().slice(0, 2)).toEqual([["mira", 12], ["tobin", null]])); // prettier-ignore
  // The undo of the browser changes a field without the focus.
  fireEvent.change(field("Mira"), { target: { value: "" } });
  await user.click(screen.getByRole("heading", { name: "Being prepared" }));
  expect(field("Mira").value).toBe("12");
  expect(results()[0]).toEqual(["mira", 12]);
  // What is not saved yet goes first.
  await user.type(field("Tobin"), `7${undoKey}`);
  expect(field("Tobin").value).toBe("");
  expect(results()[0]).toEqual(["mira", 12]);
});

test("a result that crosses the turn says the same as a drag", async () => {
  const { user, session, openCombat } = await open({ change: inCombat });
  await openCombat();
  await user.keyboard("nn");
  await user.clear(field("Ogre"));
  await user.type(field("Ogre"), "30{Enter}");
  expect(await screen.findByText("It is still the turn of Shade. No turn in this round for: Ogre.")).toBeTruthy(); // prettier-ignore
  vi.spyOn(Math, "random").mockReturnValue(0);
  await user.click(screen.getByText("Add creatures or roll"));
  await user.click(button("Options for rolling"));
  await user.click(screen.getByRole("menuitem", { name: "Roll again for all the monsters" }));
  expect(session().initiative.map(({ creatureId }) => creatureId)).toEqual(["mira", "tobin", "guard-1", "ogre", "shade"]); // prettier-ignore
  const notices = [...document.querySelectorAll(".notification")].map(
    (notice) => notice.textContent,
  );
  expect(notices).toHaveLength(1);
  expect(notices[0]).toContain("No turn in this round for: Tobin.");
});

test("with a result being typed, the undo button and those of the rows do what they say", async () => {
  const { user, session, openCombat } = await open({ change: inCombat });
  await openCombat();
  await user.keyboard("n");
  await user.clear(field("Ogre"));
  await user.type(field("Ogre"), "30");
  await user.click(button("Undo: turn passed to Guard 1"));
  expect(session().turn?.creatureId).toBe("mira");
  expect(screen.queryByText(/another window/)).toBeNull();
  await user.click(button("Remove Shade from the initiative"));
  expect(session().initiative.some(({ creatureId }) => creatureId === "shade")).toBe(false);
  expect(field("Ogre").value).toBe("30");
  // That of the message too.
  await user.click(button("Undo"));
  expect(shownOrder()).toEqual(ORDER);
  await user.click(screen.getByRole("heading", { name: "Round 1" }));
  await waitFor(() => expect(session().initiative[0]).toEqual({ creatureId: "ogre", result: 30 }));
});

test("no shortcut works while a creature is moved", async () => {
  const { user, session, openCombat } = await open({ change: inCombat });
  await openCombat();
  button("Move Ogre").focus();
  await user.keyboard(" {ArrowUp}n");
  expect(session().turn?.creatureId).toBe("mira");
  await user.keyboard("{Escape}n");
  expect(session().turn?.creatureId).toBe("guard-1");
});

test("says why a result is not good, and that one is not saved", async () => {
  const { user, backend, openCombat } = await open({ change: inCombat });
  await openCombat();
  await user.clear(field("Ogre"));
  await user.type(field("Ogre"), "99999{Enter}");
  expect(screen.getByText("Type a whole number from -1,000 to 1,000.")).toBeTruthy();
  await user.clear(field("Ogre"));
  await user.type(field("Ogre"), "9");
  act(() => backend.setOnline(false));
  await user.keyboard("{Enter}");
  act(() => backend.setOnline(true));
  expect(await screen.findByText("Not saved. Press Enter to try again.")).toBeTruthy();
  await user.click(field("Ogre"));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(screen.queryByText(/^Not saved/)).toBeNull());
});

test("of many turns that change, names a few and counts the others", () => {
  const { t } = createI18n("en");
  const creatures = Array.from({ length: 31 }, (_, index) => ({
    id: `c${index}`,
    name: `C${index}`,
  }));
  const state = { creatures, session: { turn: { round: 1, creatureId: "c0" } } } as unknown as TableState; // prettier-ignore
  const ids = creatures.map(({ id }) => id);
  expect(describeOrder(t, state, ids, [...ids.slice(1), "c0"])).toBe(
    "It is still the turn of C0. No turn in this round for: C1, C2, C3, and 27 others.",
  );
});
