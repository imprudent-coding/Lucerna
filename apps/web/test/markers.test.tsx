// @vitest-environment jsdom
import { conditionSchema, type Language } from "@lucerna/schema";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { CommandInput } from "../src/backend/backend.ts";
import { createMemoryBackend } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { parseHitPoints } from "../src/gm/combat/health.ts";
import { listChoices, searchMarkers } from "../src/gm/combat/markers/search.ts";
import { createI18n } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { markName, reminderOf } from "../src/markers/names.ts";
import { marksOfView, summarize } from "../src/markers/seriousness.ts";
import { toShownMarks } from "../src/players/players-model.ts";
import { createMapView, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
let options: MapViewOptions | undefined;
const markTokens = vi.fn<MapView["markTokens"]>();

beforeEach(() => {
  vi.clearAllMocks();
  const view = {
    canvas: document.createElement("canvas"),
    update() {},
    centerOn() {},
    holdPan() {},
    cancelDrag: () => false,
    draw() {},
    markTokens,
    setCursor() {},
    retryImages() {},
    toClient: (point: unknown) => point,
    camera: { center: [0, 0], scale: 1 },
    visibleRect: { x: 0, y: 0, width: 1e6, height: 1e6 },
    dispose() {},
  };
  vi.mocked(createMapView).mockImplementation((_, given) => {
    options = given;
    return Promise.resolve(view as unknown as MapView);
  });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
  localStorage.clear();
});

async function open({
  isCombat = true,
  language = "en",
}: { isCombat?: boolean; language?: Language } = {}) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  const [table] = data.tables;
  if (!table) throw new Error("There is no table");
  if (isCombat) {
    table.session.initiative = ["mira", "guard-1", "tobin", "ogre"].map((creatureId) => ({ creatureId, result: 9 })); // prettier-ignore
    table.session.turn = { round: 1, creatureId: "mira" };
  }
  const backend = createMemoryBackend(data);
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
  const other = backend.openGmTable("sample");
  other.subscribe(() => {});
  window.history.replaceState(null, "", "/#/campaigns/sample");
  saveLanguage(language);
  render(
    <I18nextProvider i18n={createI18n(language)}>
      <App backend={backend} />
    </I18nextProvider>,
  );
  await screen.findByRole("heading", { level: 1, name: "The sunken road" });
  await waitFor(() => expect(markTokens).toHaveBeenCalled());
  const user = userEvent.setup();
  return {
    user,
    openCombat: () => user.click(screen.getByRole("tab", { name: language === "it" ? "Turni" : "Combat" })), // prettier-ignore
    /** With a click on the token, and Shift for the others. */
    select: (...ids: string[]) => {
      for (const [index, id] of ids.entries()) {
        const source = new MouseEvent("click", { shiftKey: index > 0 });
        act(() => options?.onClick?.({ tokenId: `${id}-token`, position: [0, 0], square: null, source })); // prettier-ignore
      }
    },
    /** From another window. */
    send: (command: CommandInput) => act(async () => void (await other.send(command))),
    creature: (id: string) => {
      const found = other.getSnapshot().content?.creatures.find((one) => one.id === id);
      if (!found) throw new Error(`There is no ${id}`);
      return found;
    },
    step: () => other.getSnapshot().content?.lastStep,
    seen: () => {
      const { content } = players.getSnapshot();
      if (content?.stage !== "table") throw new Error("The players see no table");
      return content;
    },
  };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const box = (name: string | RegExp) => screen.getByRole("textbox", { name });
const typesOf = ({ markers }: { markers: readonly object[] }) =>
  markers.map((marker) => ("condition" in marker ? marker.condition : (marker as { type: string }).type)); // prettier-ignore

test("damage, healing and the exact value are typed in the row, and the undo says how much", async () => {
  const { user, openCombat, creature } = await open();
  await openCombat();
  const field = box(/^Hit points of Guard 1/);
  await user.type(field, "-8{Enter}");
  expect(creature("guard-1").hitPoints.current).toBe(3);
  expect((field as HTMLInputElement).value).toBe("");
  expect(button("Undo: 8 damage to Guard 1")).toBeTruthy();
  await user.type(field, "+5{Enter}");
  expect(creature("guard-1").hitPoints.current).toBe(8);
  await user.type(field, "12{Enter}");
  expect(screen.getByText("The maximum is 11.")).toBeTruthy();
  await user.clear(field);
  await user.type(field, "2{Enter}");
  expect(creature("guard-1").hitPoints.current).toBe(2);
  // In an empty field the key takes back the last thing done.
  await user.keyboard("{Control>}z{/Control}");
  expect(creature("guard-1").hitPoints.current).toBe(8);
  await user.type(field, "x8{Enter}");
  expect(screen.getByText(/^Type -8 for damage/)).toBeTruthy();
});

test("several creatures together, and who dies or falls is said with an undo", async () => {
  const { user, openCombat, select, creature } = await open();
  await openCombat();
  select("mira", "ogre");
  expect(screen.getByRole("heading", { name: "2 creatures together" })).toBeTruthy();
  await user.type(box("Temporary hit points"), "4{Enter}");
  expect(creature("ogre").hitPoints.temporary).toBe(4);
  await user.type(box("Damage or healing"), "7{Enter}");
  expect(screen.getByText(/The exact value is for one creature/)).toBeTruthy();
  await user.clear(box("Damage or healing"));
  await user.type(box("Damage or healing"), "-15{Enter}");
  const message = screen.getByText("Ogre is dead. Mira is down.");
  expect(typesOf(creature("mira"))).toEqual(["down", "unconscious", "prone"]);
  await user.click(within(message.closest<HTMLElement>(".notification") ?? document.body).getByRole("button", { name: "Undo" })); // prettier-ignore
  expect(creature("mira").hitPoints).toMatchObject({ current: 11, temporary: 4 });
});

test("a command that changes nothing does not offer to undo what came before", async () => {
  const { user, openCombat, send } = await open();
  await send({ type: "apply_damage", creatureIds: ["ogre"], amount: 99 });
  await openCombat();
  await user.type(box(/^Hit points of Ogre/), "-3{Enter}");
  const message = screen.getByText("Nothing has changed.").closest<HTMLElement>(".notification");
  expect(within(message ?? document.body).queryByRole("button", { name: "Undo" })).toBeNull();
});

test("death saves take one click each, and the third one decides", async () => {
  const { user, openCombat, creature, send } = await open();
  await send({ type: "apply_damage", creatureIds: ["mira"], amount: 11 });
  await openCombat();
  const saves = () => within(screen.getByRole("group", { name: "Death saves of Mira" }));
  const savesOf = () => creature("mira").markers.find((marker) => marker.type === "down");
  await user.click(saves().getByRole("button", { name: "2 failures" }));
  await user.click(saves().getByRole("button", { name: "1 success" }));
  expect(savesOf()).toMatchObject({ deathSaves: { successes: 1, failures: 2 } });
  await user.click(saves().getByRole("button", { name: "2 failures" }));
  expect(savesOf()).toMatchObject({ deathSaves: { successes: 1, failures: 1 } });
  await user.click(saves().getByRole("button", { name: "3 successes" }));
  expect(screen.getByText("Mira is stable.")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "Death saves of Mira" })).toBeNull();
});

test("a click on the token and one on the icon add a marker, and another takes it away", async () => {
  const { user, openCombat, select, creature, seen } = await open({ isCombat: false });
  await openCombat();
  select("tobin");
  await user.click(button("Poisoned"));
  expect(typesOf(creature("tobin"))).toEqual(["poisoned"]);
  const view = seen();
  expect(typesOf(view.creatures.find(({ id }) => id === "tobin") ?? { markers: [] })).toEqual(["poisoned"]); // prettier-ignore
  expect(markTokens.mock.lastCall?.[0].get("tobin-token")?.icons).toHaveLength(1);
  select("tobin", "mira");
  expect(button("Poisoned").getAttribute("aria-pressed")).toBe("mixed");
  await user.click(button("Poisoned"));
  expect(typesOf(creature("mira"))).toEqual(["poisoned"]);
  await user.click(button("Poisoned"));
  expect([...creature("mira").markers, ...creature("tobin").markers]).toEqual([]);
});

test("the first letters, a duration and whose turn counts", async () => {
  const { user, openCombat, select, creature } = await open();
  await openCombat();
  select("guard-1", "ogre");
  await user.keyboard("x");
  expect(document.activeElement).toBe(box("Find a marker by its first letters"));
  await user.keyboard("poi 3{Enter}");
  expect(creature("ogre").markers).toEqual([{ type: "condition", condition: "poisoned", visibility: "everyone", roundsLeft: 3 }]); // prettier-ignore
  await user.keyboard("exh4{Enter}");
  expect(creature("ogre").markers.at(-1)).toMatchObject({ type: "exhaustion", level: 4 });
  await user.click(button("Exhaustion 2"));
  expect(creature("guard-1").markers.at(-1)).toMatchObject({ level: 2 });

  await user.type(box("Duration in rounds"), "1");
  await user.selectOptions(screen.getByLabelText("When a round counts"), "start");
  await user.selectOptions(screen.getByLabelText("Whose turn counts"), "tobin");
  await user.click(button("Stunned"));
  expect(creature("ogre").markers.at(-1)).toMatchObject({ condition: "stunned", roundsLeft: 1, turnOf: "tobin", countsAt: "start" }); // prettier-ignore
  // The duration was for that one only.
  expect((box("Duration in rounds") as HTMLInputElement).value).toBe("");
  const remove = button("Remove Stunned from Ogre");
  expect(remove.getAttribute("aria-description")).toContain("1 round left, counted at the start of the turn of Tobin."); // prettier-ignore
  await user.click(remove);
  expect(typesOf(creature("ogre"))).not.toContain("stunned");
  expect(typesOf(creature("guard-1"))).toContain("stunned");
});

test("letters that no marker has make a custom one, which can go to others too", async () => {
  const { user, openCombat, select, creature } = await open();
  await openCombat();
  select("mira");
  await user.keyboard("x");
  await user.keyboard("Hexed{Enter}");
  expect((box("Name of the marker") as HTMLInputElement).value).toBe("Hexed");
  await user.click(button("Green"));
  await user.click(button("Add"));
  const [marker] = creature("mira").markers;
  expect(marker).toMatchObject({ type: "custom", name: "Hexed", color: "#86d46c" });
  select("ogre");
  await user.click(button("Hexed"));
  expect(creature("ogre").markers).toEqual([marker]);
});

test("a marker for the GM only does not reach the players, and warns if it takes a view away", async () => {
  const { user, openCombat, select, creature, seen } = await open();
  await openCombat();
  select("mira");
  const before = JSON.stringify(seen().creatures);
  await user.click(screen.getByRole("checkbox", { name: "Only me" }));
  expect(screen.getByText(/still take away from the players what this creature sees/)).toBeTruthy();
  await user.click(button("Poisoned"));
  expect(creature("mira").markers[0]?.visibility).toBe("gm_only");
  expect(JSON.stringify(seen().creatures)).toBe(before);
  expect(markTokens.mock.lastCall?.[0].get("mira-token")?.icons[0]?.isPrivate).toBe(true);
  expect(screen.queryByText(/^Only you see this marker/)).toBeNull();
  await user.click(button("Blinded"));
  expect(screen.getByText("Only you see this marker, but the players no longer see what Mira sees.")).toBeTruthy(); // prettier-ignore
  expect(JSON.stringify(seen())).not.toContain("blinded");
  // A monster gives no view.
  select("guard-1");
  await user.click(button("Unconscious"));
  expect(screen.queryByText(/^Only you see this marker/)).toBeNull();
});

test("without the combat panel the same is over the map, from the keyboard too", async () => {
  const { user, select, creature } = await open({ isCombat: false });
  expect(screen.queryByRole("button", { name: /^Hit points and markers/ })).toBeNull();
  select("ogre");
  expect(button(/^Hit points and markers/)).toBeTruthy();
  await user.keyboard("z");
  await user.keyboard("-4{Enter}");
  expect(creature("ogre").hitPoints.current).toBe(7);
  await user.click(box("Find a marker by its first letters"));
  await user.keyboard("{ArrowDown}{ArrowRight}{Enter}");
  expect(typesOf(creature("ogre"))).toEqual(["charmed"]);
  await user.keyboard("{Escape}{Escape}");
  expect(screen.queryByRole("group", { name: "Markers" })).toBeNull();
});

test("hovering and focusing an icon show the reminder", async () => {
  const { user, openCombat, select } = await open();
  await openCombat();
  select("mira");
  await user.hover(button("Prone"));
  const tip = () => document.querySelector(".marker-tip")?.textContent;
  expect(tip()).toMatch(/^ProneOnly crawls/);
  await user.unhover(button("Prone"));
  expect(tip()).toBeUndefined();
  expect(button("Prone").getAttribute("aria-description")).toMatch(/^Only crawls/);
});

test("the first letters are those of the language of the page", async () => {
  const { user, openCombat, select, creature } = await open({ language: "it" });
  await openCombat();
  select("mira");
  await user.keyboard("x");
  await user.keyboard("avv 2{Enter}");
  expect(creature("mira").markers[0]).toMatchObject({ condition: "poisoned", roundsLeft: 2 });
  expect(button("Annulla: segnalino aggiunto a Mira")).toBeTruthy();
  const { t } = createI18n("it");
  const names = (text: string) => searchMarkers(t, listChoices({ creatures: [] }), text).found.map((choice) => markName(t, choice)); // prettier-ignore
  expect(names("pri")).toEqual(["Privo di sensi"]);
  expect(names("sensi")).toEqual(["Privo di sensi"]);
  expect(names("zzz")).toEqual([]);
});

test.each([
  ["-8", { kind: "damage", amount: 8 }],
  ["\u22128", { kind: "damage", amount: 8 }],
  [" + 5 ", { kind: "healing", amount: 5 }],
  ["=0", { kind: "exact", value: 0 }],
  ["12", { kind: "exact", value: 12 }],
  ["-0", undefined],
  ["8-", undefined],
  ["1.5", undefined],
  ["-999999", undefined],
])("reads %j", (text, expected) => {
  expect(parseHitPoints(text)).toEqual(expected);
});

test.each(["en", "it"] as const)("every condition has a reminder, in %s", (language) => {
  const { t } = createI18n(language);
  for (const condition of conditionSchema.options) {
    expect(reminderOf(t, { type: "condition", condition })?.length).toBeGreaterThan(20);
  }
});

test("the four most serious icons come first, and the state at 0 hit points says two of them", () => {
  const condition = (condition: "prone" | "poisoned" | "unconscious" | "deafened" | "blinded" | "stunned") => ({ type: "condition", condition }) as const; // prettier-ignore
  const marks = (["prone", "poisoned", "unconscious", "deafened", "blinded", "stunned"] as const).map(condition); // prettier-ignore
  const shown = summarize([{ type: "concentration" }, ...marks]);
  expect(typesOf({ markers: shown.icons })).toEqual(["unconscious", "stunned", "blinded", "poisoned"]); // prettier-ignore
  expect(shown).toMatchObject({ vital: null, isProne: true, others: 3 });
  const down = summarize([condition("prone"), condition("unconscious"), { type: "down" }]);
  expect(down).toEqual({ vital: "down", isProne: true, icons: [{ type: "down" }], others: 0 });
});

test("the players' tokens have only what is in their view, with who is wounded", async () => {
  const { send, seen } = await open();
  await send({ type: "set_vision_mode", visionMode: "everything" });
  await send({ type: "apply_damage", creatureIds: ["guard-1"], amount: 2 });
  const view = seen();
  expect(toShownMarks(view).size).toBe(0);
  const creatures = view.creatures.map((one) => (one.kind === "monster" ? { ...one, wounded: one.id === "guard-1" } : one)); // prettier-ignore
  const marks = toShownMarks({ ...view, creatures });
  expect([...marks.keys()]).toEqual(["guard-1-token"]);
  expect(marks.get("guard-1-token")?.icons).toEqual([{ mark: { type: "wounded" }, isPrivate: false }]); // prettier-ignore
  expect(creatures.flatMap(marksOfView)).toEqual([{ type: "wounded" }]);
});
