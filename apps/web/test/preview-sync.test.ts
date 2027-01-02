import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CommandInput, Result, Table } from "../src/backend/backend.ts";
import { createI18n } from "../src/i18n/i18n.ts";
import { createGmBackend, type GmBackend, type Sample } from "../src/preview/gm-backend.ts";
import { createPlayersBackend } from "../src/preview/players-backend.ts";
import { createSample } from "../src/preview/sample.ts";
import {
  CAMPAIGN_ID,
  GM_CHANNEL,
  PLAYERS_CHANNEL,
  SAMPLE_PLAYERS_KEY,
  type StoredImage,
} from "../src/preview/sync.ts";

/** What the sample draws, which another version can change. */
const drawing = vi.hoisted(() => ({ map: new Blob(["old"]) }));
vi.mock("../src/preview/map-images.ts", () => ({
  drawMapPart: () => Promise.resolve(drawing.map),
  drawClearing: () => Promise.resolve(drawing.map),
}));
vi.mock("../src/preview/portraits.ts", () => ({
  drawPortrait: () => Promise.resolve(new Blob(["token"])),
}));
vi.mock("../src/preview/prepare-image.ts", () => ({
  prepareImage: (source: Blob) =>
    Promise.resolve({ ok: true, value: { width: 700, height: 350, source } }),
}));

interface Tab {
  isClosed: boolean;
  /** What arrived on each channel. */
  received: { channel: string; text: string }[];
  closing: (() => void)[];
}
let tab: Tab;
let channels: FakeChannel[];

/** Delivers later and in order, as a browser does, with a copy of the message. */
class FakeChannel {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  readonly name: string;
  readonly tab = tab;
  constructor(name: string) {
    this.name = name;
    channels.push(this);
  }
  postMessage(message: unknown) {
    if (this.tab.isClosed) return;
    for (const other of channels) {
      if (other === this || other.name !== this.name) continue;
      const data = copy(message);
      setTimeout(() => {
        if (other.tab.isClosed || !channels.includes(other)) return;
        other.tab.received.push({ channel: this.name, text: describe(data) });
        other.onmessage?.({ data });
      });
    }
  }
  close() {
    channels = channels.filter((channel) => channel !== this);
  }
}
/** Files stay the same object here, so that they can be compared. */
const copy = (value: unknown): unknown => {
  if (value instanceof Blob || typeof value !== "object" || value === null) return value;
  if (value instanceof Map) return new Map([...value].map(([id, item]) => [id, copy(item)]));
  if (Array.isArray(value)) return value.map(copy);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]));
};
const describe = (data: unknown) =>
  JSON.stringify(data, (_, value: unknown) => (value instanceof Map ? [...value] : value));

/** One lock, exclusive, which goes to the next tab that waits. */
function createLocks() {
  let isHeld = false;
  let waiting: { owner: Tab; take: () => void }[] = [];
  const next = () => {
    waiting = waiting.filter(({ owner }) => !owner.isClosed);
    const first = waiting.shift();
    isHeld = first !== undefined;
    first?.take();
  };
  return {
    request: (_: string, run: () => Promise<unknown>) =>
      new Promise((_, reject) => {
        const owner = tab;
        const take = () => {
          owner.closing.push(next);
          run().catch((error: Error) => {
            next();
            reject(error);
          });
        };
        waiting.push({ owner, take });
        if (!isHeld) next();
      }),
    query: () => Promise.resolve({ held: isHeld ? [{ name: "lucerna-preview-gm" }] : [] }),
  };
}

beforeEach(() => {
  channels = [];
  vi.stubGlobal("BroadcastChannel", FakeChannel);
  vi.stubGlobal("navigator", { locks: createLocks() });
});
/** The players' screens of a test. An open one goes on looking for the GM screen. */
const opened: (() => void)[] = [];
afterEach(() => {
  for (const close of opened.splice(0)) close();
  vi.unstubAllGlobals();
});

function openTab(): Tab {
  tab = { isClosed: false, received: [], closing: [] };
  return tab;
}
function closeTab(closed: Tab) {
  closed.isClosed = true;
  for (const close of closed.closing) close();
}

const PICTURE = new Blob(["picture"]);
const NAMES = "inn cave clearing mira wolf tobin sela goblin ogre shade".split(" ");
const drawImages = () =>
  Promise.resolve(
    new Map<string, StoredImage>(
      NAMES.map((name) => [`sample-${name}-1`, { width: 10, height: 10, source: PICTURE }]),
    ),
  );

async function follow<Content>(table: Table<Content>) {
  const listener = vi.fn();
  const close = table.subscribe(listener);
  await vi.waitFor(() => expect(table.getSnapshot().connection).toBe("connected"));
  return { listener, close };
}

async function openGm(draw: Partial<Sample> = { drawImages }) {
  const owner = openTab();
  const sample = { ...createSample(createI18n("en")), ...draw };
  const backend = await createGmBackend(sample, "en");
  const table = backend.openGmTable(CAMPAIGN_ID);
  await follow(table);
  const positionOf = (id: string) =>
    table.getSnapshot().content?.tokens.find((token) => token.id === id)?.position;
  return { tab: owner, backend, table, positionOf };
}

function openPlayers(key = SAMPLE_PLAYERS_KEY) {
  const owner = openTab();
  const table = createPlayersBackend().openPlayersTable(key);
  const listener = vi.fn();
  const close = table.subscribe(listener);
  opened.push(close);
  const view = () => {
    const { content } = table.getSnapshot();
    if (content?.stage !== "table") throw new Error("The table is not shown");
    return content;
  };
  const isConnected = () =>
    vi.waitFor(() => expect(table.getSnapshot().connection).toBe("connected"), 3000);
  const positions = () => view().scene?.tokens.map(({ position }) => position) ?? [];
  return { tab: owner, table, listener, close, view, isConnected, positions };
}

const move = (x: number, tokenId = "mira-token"): CommandInput => ({
  type: "move_token",
  tokenId,
  position: [x, 35],
});
const codeOf = (result: Result<unknown>) => (result.ok ? null : result.error.code);
function valueOf<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

test("a moved token reaches the players, and nothing private ever does", async () => {
  const gm = await openGm();
  const players = openPlayers();
  await players.isConnected();
  valueOf(await gm.table.send(move(105)));
  await vi.waitFor(() => expect(players.positions()).toContainEqual([105, 35]));

  players.listener.mockClear();
  valueOf(await gm.table.send(move(175, "shade-token")));
  const upload = valueOf(await gm.backend.requests.uploadImage(CAMPAIGN_ID, "map", PICTURE));
  await settle();
  expect(players.listener).not.toHaveBeenCalled();

  const received = players.tab.received;
  expect(new Set(received.map(({ channel }) => channel))).toEqual(new Set([PLAYERS_CHANNEL]));
  const text = received.map((message) => message.text).join("\n");
  expect(text).toContain("sample-mira-1");
  const secrets = ["shade", "Shade", "The old inn", "cave", "ogre", "wolf", "hitPoints", upload.id];
  for (const secret of secrets) expect(text).not.toContain(secret);
  expect(players.table.imageSource("sample-inn-1")).toBe(PICTURE);
  expect(players.table.imageSource("sample-cave-1")).toBeUndefined();
});

test("another scene, its framing and an image of the visitor reach the players", async () => {
  const gm = await openGm();
  const players = openPlayers();
  await players.isConnected();
  const file = new Blob(["mine"]);
  const { id: imageId } = valueOf(await gm.backend.requests.uploadImage(CAMPAIGN_ID, "map", file));
  const grid = { size: 70, offsetX: 0, offsetY: 0 };
  const created = await gm.table.send({ type: "create_scene", name: "Mine", imageId, grid });
  const [sceneId = ""] = valueOf(created).createdIds;
  valueOf(await gm.table.send({ type: "show_scene", sceneId }));
  const framing = { x: 0, y: 0, width: 350, height: 140 };
  valueOf(await gm.table.send({ type: "set_framing", sceneId, area: framing }));
  await vi.waitFor(() => expect(players.view().scene?.framing).toEqual(framing));
  expect(players.view().scene?.tokens).toEqual([]);
  expect(players.table.imageSource(imageId)).toBe(file);
  expect(players.table.imageSource("sample-inn-1")).toBeUndefined();
});

test("a players' screen alone waits, and follows the GM screen that opens, closes and returns", async () => {
  const players = openPlayers();
  await settle();
  expect(players.table.getSnapshot()).toMatchObject({ connection: "connecting", content: null });
  const gm = await openGm();
  await players.isConnected();
  valueOf(await gm.table.send(move(105)));
  await vi.waitFor(() => expect(players.positions()).toContainEqual([105, 35]));

  closeTab(gm.tab);
  await vi.waitFor(() => expect(players.table.getSnapshot().connection).toBe("reconnecting"), 3000);
  expect(players.positions()).toContainEqual([105, 35]);

  // It starts from the sample again.
  await openGm();
  await players.isConnected();
  expect(players.positions()).not.toContainEqual([105, 35]);
});

test("a players' screen that closes and opens again finds the table as it is", async () => {
  const gm = await openGm();
  const first = openPlayers();
  await first.isConnected();
  first.close();
  valueOf(await gm.table.send(move(105)));
  const second = openPlayers();
  await second.isConnected();
  expect(second.positions()).toContainEqual([105, 35]);
});

test("a players' screen that opens while it is frozen shows the moment before, and nothing since", async () => {
  const gm = await openGm();
  const first = openPlayers();
  await first.isConnected();
  valueOf(await gm.table.send(move(105)));
  await vi.waitFor(() => expect(first.positions()).toContainEqual([105, 35]));
  valueOf(await gm.table.send({ type: "set_vision_mode", visionMode: "frozen" }));
  valueOf(await gm.table.send(move(175)));
  const second = openPlayers();
  await vi.waitFor(() => expect(second.table.getSnapshot().content?.stage).toBe("frozen"));
  const [before = "", now = ""] = second.tab.received
    .map(({ text }) => text)
    .filter((text) => text.includes("stage"))
    .slice(-2);
  expect(before).toContain("[105,35]");
  expect(now).toContain("frozen");
  for (const { tab } of [first, second]) {
    expect(tab.received.some(({ text }) => text.includes("[175,35]"))).toBe(false);
  }
  expect(second.table.imageSource("sample-inn-1")).toBe(PICTURE);
});

test("two GM screens share one campaign, and the second goes on when the first closes", async () => {
  const first = await openGm();
  const second = await openGm();
  const third = await openGm();
  const players = openPlayers();
  await players.isConnected();

  valueOf(await second.table.send(move(105)));
  // The one that asked already has it, as the map needs.
  expect(second.positionOf("mira-token")).toEqual([105, 35]);
  expect(first.positionOf("mira-token")).toEqual([105, 35]);
  await vi.waitFor(() => expect(third.positionOf("mira-token")).toEqual([105, 35]));
  expect(codeOf(await second.table.send(move(105, "nobody")))).toBe("not_found");

  const file = new Blob(["mine"]);
  const upload = await second.backend.requests.uploadImage(CAMPAIGN_ID, "map", file);
  const { id } = valueOf(upload);
  expect(first.table.imageSource(id)).toBe(file);

  // Nobody answers what was asked to the first at the last moment.
  const unanswered = [second.table.send(move(245)), third.table.send(move(245))];
  closeTab(first.tab);
  for (const result of await Promise.all(unanswered))
    expect(codeOf(result)).toBe("connection_lost");

  valueOf(await third.table.send(move(175)));
  expect(second.positionOf("mira-token")).toEqual([175, 35]);
  expect(third.table.imageSource(id)).toBe(file);
  await vi.waitFor(() => expect(players.positions()).toContainEqual([175, 35]));
});

test("start again forgets the changes and the images of the visitor, in every GM screen", async () => {
  const first = await openGm();
  const second = await openGm();
  const players = openPlayers();
  await players.isConnected();
  const before = first.table.getSnapshot().content;
  const upload = await first.backend.requests.uploadImage(CAMPAIGN_ID, "map", PICTURE);
  const { id } = valueOf(upload);
  valueOf(await first.table.send(move(105)));
  valueOf(await first.table.send({ type: "show_scene", sceneId: "cave" }));
  await vi.waitFor(() => expect(players.table.imageSource("sample-cave-1")).toBeDefined());

  valueOf(await second.backend.reset("en"));
  for (const { table } of [first, second]) {
    expect(table.getSnapshot().content).toEqual(before);
    expect(table.imageSource(id)).toBeUndefined();
    expect(table.imageSource("sample-inn-1")).toBe(PICTURE);
  }
  await vi.waitFor(() => expect(players.table.imageSource("sample-inn-1")).toBe(PICTURE));
});

test("what happened in play can be undone in another GM screen, and not after starting again", async () => {
  const first = await openGm();
  const second = await openGm();
  const contentOf = ({ table }: typeof first) => table.getSnapshot().content;
  const before = contentOf(first)?.creatures;
  const creatureIds = [before?.[0]?.id ?? ""];
  const damage: CommandInput = { type: "apply_damage", creatureIds, amount: 1 };
  valueOf(await first.table.send(damage));
  await vi.waitFor(() => expect(contentOf(second)?.lastStep).toBeDefined());
  closeTab(first.tab);
  await settle();
  const stepId = contentOf(second)?.lastStep?.id ?? 0;
  valueOf(await second.table.send({ type: "undo", stepId }));
  expect(contentOf(second)?.creatures).toEqual(before);

  valueOf(await second.table.send(damage));
  const old = contentOf(second)?.lastStep?.id ?? 0;
  valueOf(await second.backend.reset("en"));
  expect(contentOf(second)?.lastStep).toBeUndefined();
  valueOf(await second.table.send(damage));
  expect(contentOf(second)?.lastStep?.id).toBeGreaterThan(old);
  expect(codeOf(await second.table.send({ type: "undo", stepId: old }))).toBe("not_applicable");
});

test("a screen of the players left open gets the new map of another version of the sample", async () => {
  const pictureOf = ({ table, view }: ReturnType<typeof openPlayers>) =>
    table.imageSource(view().scene?.image.fileId ?? "");
  const old = await openGm({});
  const players = openPlayers();
  await vi.waitFor(() => expect(pictureOf(players)).toBe(drawing.map));
  const portrait = players.view().creatures[0]?.imageId;
  const before = drawing.map;

  drawing.map = new Blob(["new"]);
  const next = openGm({});
  closeTab(old.tab);
  // It took the campaign of the old one, and starts it again.
  valueOf(await (await next).backend.reset("en"));
  await vi.waitFor(() => expect(pictureOf(players)).toBe(drawing.map));
  expect(pictureOf(players)).not.toBe(before);
  // What did not change is not another picture.
  expect(players.view().creatures[0]?.imageId).toBe(portrait);

  closeTab((await next).tab);
  drawing.map = new Blob(["newest"]);
  await openGm({});
  await vi.waitFor(() => expect(pictureOf(players)).toBe(drawing.map), 5000);
});

test("a replaced link closes the players' screens that use it", async () => {
  const first = await openGm();
  const second = await openGm();
  const players = openPlayers();
  await players.isConnected();
  const { requests } = second.backend;
  expect(valueOf(await requests.getPlayersLink(CAMPAIGN_ID))).toBe(SAMPLE_PLAYERS_KEY);
  const key = valueOf(await requests.createPlayersLink(CAMPAIGN_ID));
  expect(valueOf(await first.backend.requests.getPlayersLink(CAMPAIGN_ID))).toBe(key);
  await vi.waitFor(() => expect(players.table.getSnapshot().connection).toBe("closed"));
  expect(players.table.getSnapshot()).toMatchObject({
    content: null,
    error: { code: "link_not_valid" },
  });
  expect(players.table.imageSource("sample-inn-1")).toBeUndefined();
  await openPlayers(key).isConnected();
});

test("the sample has what the editor draws, and the players receive its secret door as a wall", async () => {
  const gm = await openGm();
  const players = openPlayers();
  await vi.waitFor(() => expect(players.view().scene).toBeDefined());
  const [inn, cave] = gm.table.getSnapshot().content?.scenes ?? [];
  expect(inn?.ambientLight).toBe("night");
  expect(new Set(inn?.openings.map(({ type }) => type))).toEqual(
    new Set(["door", "secret_door", "window"]),
  );
  for (const scene of [inn, cave]) {
    expect(scene?.walls.length).toBeGreaterThan(0);
    expect(scene?.lights.length).toBeGreaterThan(0);
    expect(scene?.zones).toHaveLength(1);
    const { width = 0, height = 0 } = scene?.image ?? {};
    const points = [
      ...(scene?.walls ?? []).flatMap((wall) => wall.points),
      ...(scene?.lights ?? []).map(({ position }) => position),
    ];
    expect(points.filter(([x, y]) => x < 0 || y < 0 || x > width || y > height)).toEqual([]);
  }

  expect(players.view().scene?.openings).toHaveLength((inn?.openings.length ?? 0) - 1);
  const received = players.tab.received.filter(({ channel }) => channel === PLAYERS_CHANNEL);
  expect(received.length).toBeGreaterThan(0);
  expect(received.filter(({ text }) => text.includes("secret"))).toEqual([]);
});

test("start again makes the link of the start page work, and keeps the newer one", async () => {
  const gm = await openGm();
  const { requests } = gm.backend;
  const key = valueOf(await requests.createPlayersLink(CAMPAIGN_ID));
  const replaced = openPlayers(key);
  await replaced.isConnected();
  valueOf(await gm.backend.reset("en"));
  expect(valueOf(await requests.getPlayersLink(CAMPAIGN_ID))).toBe(SAMPLE_PLAYERS_KEY);
  await openPlayers().isConnected();
  expect(replaced.table.getSnapshot().connection).toBe("connected");
  // None of the two outlives the next one.
  const last = valueOf(await requests.createPlayersLink(CAMPAIGN_ID));
  await vi.waitFor(() => expect(replaced.table.getSnapshot().connection).toBe("closed"));
  await openPlayers(last).isConnected();
});

test("the browser can refuse to draw the sample", async () => {
  openTab();
  const sample = {
    ...createSample(createI18n("en")),
    drawImages: () => Promise.reject(new Error("no memory")),
  };
  await expect<Promise<GmBackend>>(createGmBackend(sample, "en")).rejects.toThrow("no memory");
  expect(channels.map(({ name }) => name)).toContain(GM_CHANNEL);
});
