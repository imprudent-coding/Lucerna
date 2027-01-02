// @vitest-environment jsdom
import type { Point } from "@lucerna/engine";
import type { ImageSize, Language } from "@lucerna/schema";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { I18nextProvider } from "react-i18next";
import { StrictMode } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { App } from "../src/App.tsx";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";
import { createI18n, syncDocument } from "../src/i18n/i18n.ts";
import { saveLanguage } from "../src/i18n/language.ts";
import { createMapView, type MapView, type MapViewOptions } from "../src/rendering/map-view.ts";

vi.mock("../src/rendering/map-view.ts", () => ({ createMapView: vi.fn() }));
const canvas = document.createElement("canvas");
const view = {
  canvas,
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
  visibleRect: { x: 0, y: 0, width: 1400, height: 1400 },
  dispose: vi.fn(),
};
let options: MapViewOptions | undefined;

// jsdom does not have these.
beforeAll(() => {
  const prototype = HTMLDialogElement.prototype;
  const openers = new WeakMap<HTMLDialogElement, Element | null>();
  prototype.showModal = function () {
    openers.set(this, document.activeElement);
    this.open = true;
  };
  prototype.close = function () {
    this.open = false;
    const opener = openers.get(this);
    if (opener instanceof HTMLElement) opener.focus();
  };
  URL.createObjectURL = () => "blob:picture";
  URL.revokeObjectURL = () => {};
  document.body.append(canvas);
});
beforeEach(() => {
  vi.clearAllMocks();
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

const SIZE: ImageSize = { width: 300, height: 300 };
const SCENE = "sample-scene";

async function openTable({
  language = "en",
  change = () => {},
}: { language?: Language; change?: (data: MemoryData) => void } = {}) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data, () => Promise.resolve(SIZE));
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  players.subscribe(() => {});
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
  const table = () => {
    const [found] = data.tables;
    if (!found) throw new Error("There is no table");
    return found;
  };
  const creature = (name: string) => {
    const found = table().creatures.find((other) => other.name === name);
    if (!found) throw new Error(`There is no ${name}`);
    return found;
  };
  const tokenOf = (name: string) =>
    table().tokens.find(({ creatureId }) => creatureId === creature(name).id);
  const seen = () => JSON.stringify(players.getSnapshot().content);
  return { backend, data, table, creature, tokenOf, seen, user: userEvent.setup() };
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];
const picture = (name: string) => new File([new Uint8Array(PNG)], name, { type: "image/png" });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const dialog = () => within(screen.getByRole("dialog"));
const choosePictures = (user: ReturnType<typeof userEvent.setup>, ...files: File[]) => {
  const input = screen.getByRole("dialog").querySelector<HTMLInputElement>("input[type=file]");
  if (!input) throw new Error("There is no input");
  return user.upload(input, files);
};
const click = (tokenId: string | null, position: Point | null) =>
  act(async () => {
    options?.onClick?.({ tokenId, position, square: null, source: new MouseEvent("click") });
    await Promise.resolve();
  });
type User = ReturnType<typeof userEvent.setup>;
async function create(user: User, kind: string, name: string) {
  await user.click(button(kind));
  await user.type(dialog().getByLabelText("Name"), name);
  await user.click(dialog().getByRole("button", { name: "Create" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

test("a character needs only a name, and has no picture", async () => {
  const { user, data, creature, tokenOf } = await openTable();
  const images = data.images.size;
  await create(user, "New character", "Élan the Bright");
  expect(creature("Élan the Bright")).toMatchObject({
    kind: "character",
    armorClass: 10,
    speed: 6,
    darkvision: 0,
    hitPoints: { current: 10, max: 10 },
    appearances: [{ name: "Usual" }],
    size: 1,
  });
  expect(creature("Élan the Bright").appearances[0]).not.toHaveProperty("imageId");
  expect(data.images.size).toBe(images);
  // It is chosen, ready to be placed.
  expect(button("Élan the Bright").getAttribute("aria-pressed")).toBe("true");
  expect(tokenOf("Élan the Bright")).toBeUndefined();
});

test("the distances are written in the unit of the campaign, and the size goes to the tokens", async () => {
  const { user, creature, tokenOf } = await openTable();
  await user.click(button("Actions for Ogre"));
  await user.click(screen.getByRole("menuitem", { name: "Edit…" }));
  const fill = async (label: string, value: string) => {
    await user.clear(dialog().getByLabelText(label));
    await user.type(dialog().getByLabelText(label), value);
  };
  await fill("Speed (metres)", "12");
  await fill("Darkvision (metres)", "18");
  await fill("Hit points", "59");
  await user.selectOptions(dialog().getByLabelText("Size"), "Huge (3 × 3)");
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(creature("Ogre")).toMatchObject({ speed: 8, darkvision: 12, hitPoints: { max: 59 } });
  expect(creature("Ogre").size).toBe(3);
  expect(tokenOf("Ogre")?.size).toBe(3);
});

test("a name with nothing to read is refused beside its field", async () => {
  const { user } = await openTable();
  await user.click(button("Actions for Ogre"));
  await user.click(screen.getByRole("menuitem", { name: "Edit…" }));
  const field = dialog().getByLabelText("Name");
  await user.clear(field);
  await user.type(field, "   ");
  await user.click(dialog().getByRole("button", { name: "Save" }));
  expect(await dialog().findByText("This text is empty.")).toBeTruthy();
  expect(field.getAttribute("aria-invalid")).toBe("true");
});

test("pictures go up one at a time, and become the appearances in order", async () => {
  const { user, backend, creature } = await openTable();
  const { requests } = backend;
  const uploadImage = requests.uploadImage.bind(requests);
  let running = 0;
  let most = 0;
  backend.requests.uploadImage = async (...given) => {
    most = Math.max(most, ++running);
    const answer = await uploadImage(...given);
    running--;
    return answer;
  };
  await user.click(button("New character"));
  await user.type(dialog().getByLabelText("Name"), "Aster");
  await choosePictures(user, picture("spring.png"), picture("summer.png"), picture("autumn.png"));
  await dialog().findByText("Autumn");
  await user.selectOptions(dialog().getByLabelText("Size"), "Large (2 × 2)");
  await user.click(dialog().getByRole("button", { name: "Create" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  const { appearances, defaultAppearanceId, size } = creature("Aster");
  expect(appearances.map(({ name }) => name)).toEqual(["Spring", "Summer", "Autumn"]);
  expect(size).toBe(2);
  expect(appearances.every((look) => !("size" in look))).toBe(true);
  expect(defaultAppearanceId).toBe(appearances[0]?.id);
  expect(most).toBe(1);
});

test("an upload shows its progress and can be cancelled, and a wrong file says why", async () => {
  const { user, backend } = await openTable();
  const signals: AbortSignal[] = [];
  let progress: ((part: number) => void) | undefined;
  backend.requests.uploadImage = (_campaign, _kind, _file, given) => {
    if (given?.signal) signals.push(given.signal);
    progress = given?.onProgress;
    return new Promise(() => {});
  };
  await user.click(button("New character"));
  await choosePictures(user, picture("one.png"), picture("two.png"));
  await waitFor(() => expect(progress).toBeDefined());
  act(() => progress?.(0.25));
  const bar = dialog().getByRole("progressbar", { name: "Uploading one.png" });
  expect(bar.getAttribute("value")).toBe("0.25");
  expect(dialog().getByText("Waiting for its turn")).toBeTruthy();
  const last = () => signals.at(-1);
  const first = last();
  await user.click(
    within(dialog().getByRole("list", { name: "Pictures being uploaded" })).getAllByRole("button", {
      name: "Cancel",
    })[0] as HTMLElement,
  );
  expect(first?.aborted).toBe(true);
  await dialog().findByRole("progressbar", { name: "Uploading two.png" });
  await waitFor(() => expect(last()).not.toBe(first));

  // Closing the dialog stops the rest.
  const second = last();
  await user.click(dialog().getByRole("button", { name: "Close" }));
  expect(second?.aborted).toBe(true);

  await user.click(button("New character"));
  fireEvent.change(
    screen.getByRole("dialog").querySelector("input[type=file]") as HTMLInputElement,
    { target: { files: [new File(["<svg/>"], "bad.png")] } },
  );
  expect(await dialog().findByText(/^This is not an image that can be used/)).toBeTruthy();
});

test("the appearances can be named, chosen, sized and removed, and players get only one", async () => {
  const { user, creature, seen } = await openTable();
  await create(user, "New character", "Aster");
  await user.click(button("Place Aster on the map"));
  await click(null, [700, 700]);
  await user.click(button("Actions for Aster"));
  await user.click(screen.getByRole("menuitem", { name: "Appearances…" }));
  await choosePictures(user, picture("spring.png"), picture("winter.png"));
  await waitFor(() => expect(creature("Aster").appearances).toHaveLength(2));
  // The first went to the appearance that had none.
  const [spring, winter] = creature("Aster").appearances;
  expect([spring?.name, winter?.name]).toEqual(["Spring", "Winter"]);
  expect(seen()).toContain(spring?.imageId);
  expect(seen()).not.toContain(winter?.imageId);

  const names = dialog().getAllByLabelText("Name");
  await user.clear(names[1] as HTMLElement);
  await user.type(names[1] as HTMLElement, "Snow{Enter}");
  await waitFor(() => expect(creature("Aster").appearances[1]?.name).toBe("Snow"));
  expect(document.activeElement).toBe(names[1]);
  await user.selectOptions(dialog().getAllByLabelText("Size")[1] as HTMLElement, "Large (2 × 2)");
  await waitFor(() => expect(creature("Aster").appearances[1]?.size).toBe(2));
  await user.click(dialog().getAllByRole("radio", { name: "In use now" })[1] as HTMLElement);
  await waitFor(() => expect(creature("Aster").activeAppearanceId).toBe(winter?.id));
  expect(seen()).toContain(winter?.imageId);
  expect(seen()).not.toContain(spring?.imageId);
  expect(seen()).not.toContain("Snow");
  await user.click(dialog().getAllByRole("radio", { name: "Default" })[1] as HTMLElement);
  await waitFor(() => expect(creature("Aster").defaultAppearanceId).toBe(winter?.id));
  await user.click(dialog().getByRole("button", { name: "Actions for Spring" }));
  await user.click(screen.getByRole("menuitem", { name: "Remove" }));
  await waitFor(() => expect(creature("Aster").appearances).toHaveLength(1));
  await user.click(dialog().getByRole("button", { name: "Actions for Snow" }));
  await user.click(screen.getByRole("menuitem", { name: "Use the initials" }));
  await waitFor(() => expect(creature("Aster").appearances[0]).not.toHaveProperty("imageId"));
  expect(seen()).not.toContain(winter?.imageId);
  await user.click(dialog().getByRole("button", { name: "Actions for Snow" }));
  expect(screen.getByRole("menuitem", { name: "Remove" })).toHaveProperty("disabled", true);
});

test("a template makes numbered monsters that go together on the map, hidden", async () => {
  // Without fog, as none of the characters looks there.
  const { user, table, creature, tokenOf, seen } = await openTable({
    change: ({ tables }) => tables.forEach(({ session }) => (session.visionMode = "everything")),
  });
  await user.click(button("New template"));
  await user.type(dialog().getByLabelText("Name"), "Wolf");
  await choosePictures(user, picture("grey.png"), picture("white.png"));
  await dialog().findByText("White");
  await user.click(dialog().getByRole("button", { name: "Create" }));
  await user.click(await screen.findByRole("button", { name: "Add monsters from Wolf" }));
  await user.clear(dialog().getByLabelText("How many"));
  await user.type(dialog().getByLabelText("How many"), "6");
  await user.click(dialog().getByRole("button", { name: "Add" }));
  expect(await screen.findByText("Placing 6 creatures.")).toBeTruthy();
  // Not on the button that opened the dialog, which Enter would press again.
  expect(document.activeElement).toBe(screen.getByRole("group", { name: "Map" }));
  expect(screen.getByText(/^The players see nothing until/)).toBeTruthy();
  const used = [1, 2, 3, 4, 5, 6].map((n) => {
    const { appearances, activeAppearanceId } = creature(`Wolf ${n}`);
    return appearances.find(({ id }) => id === activeAppearanceId)?.name;
  });
  expect(used).toEqual(["Grey", "White", "Grey", "White", "Grey", "White"]);

  const before = table().tokens.length;
  await click(null, [1000, 1000]);
  await waitFor(() => expect(table().tokens).toHaveLength(before + 6));
  const tokens = [1, 2, 3, 4, 5, 6].map((n) => tokenOf(`Wolf ${n}`));
  expect(new Set(tokens.map((token) => String(token?.position))).size).toBe(6);
  expect(tokens.every((token) => token?.hidden)).toBe(true);
  expect(seen()).not.toContain("Wolf");
  expect(screen.queryByText("Placing 6 creatures.")).toBeNull();

  // The first is selected.
  expect(button("Wolf 1").getAttribute("aria-pressed")).toBe("true");
  await user.keyboard("h");
  await waitFor(() => expect(tokenOf("Wolf 1")?.hidden).toBe(false));
  expect(seen()).toContain("Wolf 1");
  expect(seen()).not.toContain("Wolf 2");
});

test("without a picture, each monster of a template shows its own initials", async () => {
  const { user, creature } = await openTable();
  await create(user, "New template", "Guard");
  await user.click(button("Add monsters from Guard"));
  await user.click(dialog().getByRole("checkbox", { name: "Then place them on the map" }));
  await user.click(dialog().getByRole("button", { name: "Add" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // "Guard 1" is already in the sample.
  expect(creature("Guard 4").appearances[0]).not.toHaveProperty("imageId");
  expect(button("Guard 4").querySelector(".thumbnail")?.textContent).toBe("G4");
  expect(screen.queryByText(/^Placing/)).toBeNull();
});

test("from the keyboard a creature goes to the middle of the view, then follows the arrows", async () => {
  const { user, tokenOf, table } = await openTable();
  const { size } = table().scenes[0]?.grid ?? { size: 0 };
  await create(user, "New character", "Aster");
  button("Place Aster on the map").focus();
  await user.keyboard("{Enter}");
  expect(screen.getByText("Placing Aster.")).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole("group", { name: "Map" }));
  expect(view.draw.mock.lastCall?.[1]).toHaveLength(1);
  await user.keyboard("{Escape}");
  expect(screen.queryByText("Placing Aster.")).toBeNull();
  expect(tokenOf("Aster")).toBeUndefined();

  button("Place Aster on the map").focus();
  await user.keyboard("{Enter}{Enter}");
  await waitFor(() => expect(tokenOf("Aster")).toBeDefined());
  const [x = 0, y = 0] = tokenOf("Aster")?.position ?? [];
  expect(Math.abs(x - 700)).toBeLessThanOrEqual(2 * size);
  expect(tokenOf("Aster")).toMatchObject({ hidden: false, size: 1, sceneId: SCENE });
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(tokenOf("Aster")?.position).toEqual([x + size, y]));
  // It cannot be placed twice.
  expect(screen.queryByRole("button", { name: "Place Aster on the map" })).toBeNull();
  expect(button("Aster").getAttribute("aria-description")).toBe("On the map");
});

test("a creature is dragged from the panel, and elsewhere nothing happens", async () => {
  const { user, tokenOf } = await openTable();
  await create(user, "New monster or NPC", "Wolf");
  const row = button("Wolf");
  const drag = async (over: Element) => {
    fireEvent.pointerDown(row, { button: 0, clientX: 1500, clientY: 300 });
    fireEvent.pointerMove(row, { clientX: 1502, clientY: 301 });
    expect(screen.queryByText("Placing Wolf.")).toBeNull();
    fireEvent.pointerMove(row, { clientX: 1400, clientY: 300 });
    expect(screen.getByText("Placing Wolf.")).toBeTruthy();
    await act(async () => {
      fireEvent.pointerMove(over, { clientX: 1000, clientY: 1000 });
      fireEvent.pointerUp(over, { clientX: 1000, clientY: 1000 });
      await Promise.resolve();
    });
    expect(screen.queryByText("Placing Wolf.")).toBeNull();
  };
  await drag(document.body);
  expect(tokenOf("Wolf")).toBeUndefined();
  await drag(canvas);
  await waitFor(() => expect(tokenOf("Wolf")).toMatchObject({ hidden: true }));
});

test("the token and its creature are selected together", async () => {
  const { user } = await openTable();
  await click("ogre-token", [0, 0]);
  expect(button("Ogre").getAttribute("aria-pressed")).toBe("true");
  await user.click(button("Mira"));
  expect(button("Ogre").getAttribute("aria-pressed")).toBe("false");
  const selected = view.update.mock.lastCall?.[0].tokens.filter((token) => token.isSelected);
  expect(selected?.map(({ id }) => id)).toEqual(["mira-token"]);
  await click(null, [0, 0]);
  expect(button("Mira").getAttribute("aria-pressed")).toBe("false");
});

test("a token is removed with Delete and put back as it was", async () => {
  const { user, tokenOf, creature, seen } = await openTable();
  const before = tokenOf("Shade");
  await user.click(button("Shade"));
  await user.keyboard("{Delete}");
  await waitFor(() => expect(tokenOf("Shade")).toBeUndefined());
  expect(creature("Shade")).toBeTruthy();
  await user.click(button("Put back"));
  await waitFor(() =>
    expect(tokenOf("Shade")).toEqual({ ...before, id: expect.any(String) as string }),
  );
  expect(seen()).not.toContain("Shade");
  expect(screen.queryByRole("button", { name: "Put back" })).toBeNull();
});

test("a token cannot be put back after its creature was placed again", async () => {
  const { user, tokenOf, table } = await openTable();
  await user.click(button("Shade"));
  await user.keyboard("{Delete}");
  await waitFor(() => expect(tokenOf("Shade")).toBeUndefined());
  expect(button("Put back")).toBeTruthy();
  await user.click(button("Place Shade on the map"));
  await click(null, [700, 700]);
  await waitFor(() => expect(tokenOf("Shade")).toBeDefined());
  await waitFor(() => expect(screen.queryByRole("button", { name: "Put back" })).toBeNull());
  const id = tokenOf("Shade")?.creatureId;
  expect(table().tokens.filter(({ creatureId }) => creatureId === id)).toHaveLength(1);
});

test("a token put back has the size that its creature has now", async () => {
  const { user, tokenOf, creature } = await openTable();
  await user.click(button("Shade"));
  await user.keyboard("{Delete}");
  await waitFor(() => expect(tokenOf("Shade")).toBeUndefined());
  await user.click(button("Actions for Shade"));
  await user.click(screen.getByRole("menuitem", { name: "Edit…" }));
  await user.selectOptions(dialog().getByLabelText("Size"), "Huge (3 × 3)");
  await user.click(dialog().getByRole("button", { name: "Save" }));
  await waitFor(() => expect(creature("Shade").size).toBe(3));
  await user.click(button("Put back"));
  await waitFor(() => expect(tokenOf("Shade")?.size).toBe(3));
});

test("more creatures than one command can place are offered in groups", async () => {
  const { user } = await openTable({
    change: (data) => {
      const [table] = data.tables;
      const model = table?.creatures.find(({ kind }) => kind === "monster");
      if (!table || !model) return;
      const many = Array.from({ length: 602 }, (_, i) => ({ ...model, id: `m${i}`, name: `Rat ${i}` })); // prettier-ignore
      table.creatures = [...table.creatures, ...many];
    },
  });
  await user.click(button("Place the first 500 of 602 on the map"));
  expect(screen.getByText("Placing 500 creatures.")).toBeTruthy();
  await click(null, [700, 700]);
  expect(await screen.findByRole("button", { name: "Place all 102 on the map" })).toBeTruthy();
}, 30_000);

test("the menu of a token shows the appearances, and a key goes to the next", async () => {
  const { user, creature, seen } = await openTable({
    change: (data) => {
      const [table] = data.tables;
      if (!table) return;
      const look = (id: string) => ({ id, name: id, imageId: `${id}-image` });
      table.creatures = table.creatures.map((other) =>
        other.name === "Mira"
          ? { ...other, appearances: [look("usual"), look("summer"), look("winter")] }
          : other,
      );
    },
  });
  await user.click(button("Mira"));
  await user.keyboard("t");
  const items = screen.getAllByRole("menuitemradio");
  expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]); // prettier-ignore
  await user.click(screen.getByRole("menuitemradio", { name: "summer" }));
  await waitFor(() => expect(creature("Mira").activeAppearanceId).toBe("summer"));
  expect(seen()).toContain("summer-image");
  await user.keyboard("a");
  await waitFor(() => expect(creature("Mira").activeAppearanceId).toBe("winter"));
  await user.keyboard("a");
  await waitFor(() => expect(creature("Mira").activeAppearanceId).toBe("usual"));
  // One appearance is not a choice.
  await user.click(button("Ogre"));
  await user.keyboard("t");
  expect(screen.queryByRole("menuitemradio")).toBeNull();
});

test("the deletion says how many tokens go with the creature", async () => {
  const { user, table } = await openTable();
  await user.click(button("Actions for Ogre"));
  await user.click(screen.getByRole("menuitem", { name: "Delete…" }));
  const question = within(screen.getByRole("alertdialog", { name: "Delete Ogre?" }));
  expect(question.getByText(/^Its token goes away too/)).toBeTruthy();
  await user.click(question.getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(table().creatures.some(({ name }) => name === "Ogre")).toBe(false));
  expect(table().tokens.some(({ id }) => id === "ogre-token")).toBe(false);
});

test("the search finds among many, and places only those found", async () => {
  const { user } = await openTable({
    language: "it",
    change: (data) => {
      const [table] = data.tables;
      const [model] = table?.creatures ?? [];
      if (!table || !model) return;
      const many = Array.from({ length: 100 }, (_, i) => ({
        ...model,
        id: `many-${i}`,
        kind: "monster" as const,
        name: `${i % 10 === 0 ? "Orco" : "Lupo"} ${i + 1}`,
      }));
      table.creatures = [...table.creatures, ...many];
    },
  });
  const monsters = () => within(screen.getByRole("region", { name: "Mostri e PNG" }));
  expect(monsters().getAllByRole("listitem")).toHaveLength(103);
  await user.type(screen.getByLabelText("Cerca per nome"), "orco");
  expect(monsters().getAllByRole("listitem")).toHaveLength(10);
  expect(screen.queryByRole("region", { name: "Personaggi" })).toBeNull();
  await user.click(button("Metti tutti e 10 sulla mappa"));
  expect(screen.getByText("Dove vanno 10 creature?")).toBeTruthy();
  await user.type(screen.getByLabelText("Cerca per nome"), "zzz");
  expect(screen.getByText("Nessuna creatura si chiama «orcozzz».")).toBeTruthy();
});
