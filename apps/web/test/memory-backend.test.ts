import { expect, test, vi } from "vitest";
import type { CommandInput, Result, Table } from "../src/backend/backend.ts";
import { createMemoryBackend, type MemoryData } from "../src/backend/memory-backend.ts";
import { createSampleData, SAMPLE_PLAYERS_KEY } from "../src/backend/sample.ts";

async function setUp(change: (data: MemoryData) => void = () => {}) {
  const data = await createSampleData(() => Promise.resolve(new Blob(["map"])));
  change(data);
  const backend = createMemoryBackend(data, () => Promise.resolve({ width: 20, height: 10 }));
  return { backend, data, requests: backend.requests };
}

/** Subscribes, and waits for the first content. */
async function open<Content>(table: Table<Content>) {
  const listener = vi.fn();
  const close = table.subscribe(listener);
  await vi.waitFor(() => expect(listener).toHaveBeenCalled());
  return { listener, close };
}

function valueOf<Value>(result: Result<Value>): Value {
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}
const codeOf = (result: Result<unknown>) => (result.ok ? null : result.error.code);

const MOVE: Extract<CommandInput, { type: "move_token" }> = {
  type: "move_token",
  tokenId: "mira-token",
  position: [105, 105],
};

test("an accepted command is in the content when its promise settles", async () => {
  const { backend } = await setUp();
  const table = backend.openGmTable("sample");
  expect(table.getSnapshot().connection).toBe("connecting");
  await open(table);
  expect(await table.send(MOVE)).toEqual({ ok: true, value: { createdIds: [] } });
  const token = table.getSnapshot().content?.tokens.find(({ id }) => id === "mira-token");
  expect(token?.position).toEqual([105, 105]);
});

test("a refused command gives its error and changes nothing", async () => {
  const { backend } = await setUp();
  const table = backend.openGmTable("sample");
  const { listener } = await open(table);
  listener.mockClear();
  expect(codeOf(await table.send({ ...MOVE, tokenId: "nobody" }))).toBe("not_found");
  expect(codeOf(await table.send({ ...MOVE, tokenId: "not an id" }))).toBe("invalid_message");
  expect(listener).not.toHaveBeenCalled();
});

test("without a connection every promise settles, and the table recovers", async () => {
  const { backend, requests } = await setUp();
  const table = backend.openGmTable("sample");
  expect(codeOf(await table.send(MOVE))).toBe("connection_lost");
  const { close } = await open(table);
  const sent = table.send(MOVE);
  backend.setOnline(false);
  expect(codeOf(await sent)).toBe("connection_lost");
  expect(table.getSnapshot()).toMatchObject({ connection: "reconnecting" });
  expect(table.getSnapshot().content).not.toBeNull();
  expect(codeOf(await requests.listCampaigns())).toBe("connection_lost");

  backend.setOnline(true);
  expect(table.getSnapshot().connection).toBe("connected");
  expect(codeOf(await table.send(MOVE))).toBeNull();
  close();
  expect(codeOf(await table.send(MOVE))).toBe("connection_lost");
});

test("the players' table has nothing private, and is silent about private changes", async () => {
  const { backend } = await setUp();
  const gm = backend.openGmTable("sample");
  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  await open(gm);
  const { listener } = await open(players);
  const upload = valueOf(await backend.requests.uploadImage("sample", "map", new Blob(["next"])));

  const text = JSON.stringify(players.getSnapshot());
  expect(text).toContain("Mira");
  for (const secret of ["shade", "Shade", "secret_door", "The old house", "hitPoints"]) {
    expect(JSON.stringify(gm.getSnapshot())).toContain(secret);
    expect(text).not.toContain(secret);
  }
  expect(players.imageSource("sample-map")).toBeInstanceOf(Blob);
  expect(gm.imageSource(upload.id)).toBeInstanceOf(Blob);
  expect(players.imageSource(upload.id)).toBeUndefined();

  listener.mockClear();
  valueOf(await gm.send({ ...MOVE, tokenId: "shade-token" }));
  expect(listener).not.toHaveBeenCalled();
  valueOf(await gm.send(MOVE));
  expect(listener).toHaveBeenCalledOnce();
});

test("a players' table opened while it is frozen has the view before, and then only that it is frozen", async () => {
  const { backend } = await setUp();
  const gm = backend.openGmTable("sample");
  await open(gm);
  valueOf(await gm.send(MOVE));
  valueOf(await gm.send({ type: "set_vision_mode", visionMode: "frozen" }));
  valueOf(await gm.send({ ...MOVE, position: [175, 105] }));

  const players = backend.openPlayersTable(SAMPLE_PLAYERS_KEY);
  const seen: (string | undefined)[] = [];
  players.subscribe(() => seen.push(JSON.stringify(players.getSnapshot().content)));
  await vi.waitFor(() => expect(players.getSnapshot().content?.stage).toBe("frozen"));
  expect(seen).toHaveLength(2);
  expect(seen[0]).toContain("[105,105]");
  expect(seen.join()).not.toContain("[175,105]");
  expect(players.imageSource("sample-map")).toBeInstanceOf(Blob);
  valueOf(await gm.send({ type: "set_vision_mode", visionMode: "party" }));
  expect(seen[2]).toContain("[175,105]");
});

test("a wrong key or the campaign of another GM closes the table", async () => {
  const { backend } = await setUp((data) => {
    for (const { campaign } of data.tables) campaign.ownerId = "someone";
  });
  const players = backend.openPlayersTable("wrong");
  await open(players);
  expect(players.getSnapshot()).toMatchObject({
    connection: "closed",
    content: null,
    error: { code: "link_not_valid" },
  });
  const gm = backend.openGmTable("sample");
  await open(gm);
  expect(gm.getSnapshot().error?.code).toBe("not_found");
  expect(gm.imageSource("sample-map")).toBeUndefined();
  expect(codeOf(await gm.send(MOVE))).toBe("connection_lost");
  expect(valueOf(await backend.requests.listCampaigns()).campaigns).toEqual([]);
  expect(codeOf(await backend.requests.deleteCampaign("sample"))).toBe("not_found");
});

test("the first start creates one administrator, with the code", async () => {
  const { requests } = await setUp((data) => {
    data.users = [];
    delete data.currentUserId;
  });
  expect(valueOf(await requests.getSetupStatus())).toEqual({ needed: true, configured: true });
  const input = { code: "sample-setup-code", name: "Ada", password: "long enough for it" };
  expect(codeOf(await requests.setUp({ ...input, code: "no" }))).toBe("wrong_setup_code");
  expect(codeOf(await requests.setUp({ ...input, name: " " }))).toBe("invalid_message");
  expect(codeOf(await requests.setUp({ ...input, password: "short" }))).toBe("invalid_message");
  const user = valueOf(await requests.setUp(input));
  expect(user).toMatchObject({ name: "Ada", role: "administrator" });
  expect(valueOf(await requests.getCurrentUser())).toEqual(user);
  expect(codeOf(await requests.setUp(input))).toBe("setup_done");
});

test("without a code in the configuration there is no setup", async () => {
  const { requests } = await setUp((data) => {
    data.users = [];
    delete data.setupCode;
  });
  expect(valueOf(await requests.getSetupStatus()).configured).toBe(false);
  const input = { code: "x", name: "Ada", password: "long enough for it" };
  expect(codeOf(await requests.setUp(input))).toBe("setup_not_configured");
});

test("accounts: login, logout, changes and what a GM cannot do", async () => {
  const { backend, requests } = await setUp();
  const gm = valueOf(
    await requests.createUser({ name: "Bo", password: "first password", role: "gm" }),
  );
  expect(JSON.stringify(valueOf(await requests.listUsers()))).not.toContain("first password");
  expect(
    codeOf(await requests.createUser({ name: "BO", password: "first password", role: "gm" })),
  ).toBe("name_taken");
  expect(codeOf(await requests.changeUser("gm", { role: "gm" }))).toBe("last_administrator");

  valueOf(await requests.logOut());
  expect(valueOf(await requests.getCurrentUser())).toBeNull();
  expect(codeOf(await requests.listCampaigns())).toBe("not_signed_in");
  expect(codeOf(await requests.logIn({ name: "Bo", password: "wrong" }))).toBe("wrong_credentials");
  valueOf(await requests.logIn({ name: "bo", password: "first password" }));
  expect(codeOf(await requests.listUsers())).toBe("forbidden");
  expect(valueOf(await requests.changeOwnAccount({ language: "it" })).language).toBe("it");
  expect(valueOf(await requests.changeOwnAccount({ language: null })).language).toBeUndefined();
  const change = { currentPassword: "first password", newPassword: "second password" };
  expect(codeOf(await requests.changeOwnPassword({ ...change, currentPassword: "x" }))).toBe(
    "wrong_password",
  );
  valueOf(await requests.changeOwnPassword(change));

  const listener = vi.fn();
  backend.onSessionEnd(listener);
  backend.endSession();
  expect(listener).toHaveBeenCalledOnce();
  valueOf(await requests.logIn({ name: "admin", password: "sample-password" }));
  valueOf(await requests.changeUser(gm.id, { disabled: true }));
  expect(codeOf(await requests.logIn({ name: "Bo", password: "second password" }))).toBe(
    "wrong_credentials",
  );

  valueOf(await requests.setPassword("gm", { password: "another password" }));
  expect(listener).toHaveBeenCalledTimes(2);
  expect(codeOf(await requests.logOutEverywhere())).toBe("not_signed_in");
});

test("the GM reads, replaces and revokes the link of the players' screen", async () => {
  const { backend, requests } = await setUp();
  const open = (key: string) => {
    const table = backend.openPlayersTable(key);
    table.subscribe(() => {});
    return table;
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve));
  const first = open(SAMPLE_PLAYERS_KEY);
  await settled();
  expect(valueOf(await requests.getPlayersLink("sample"))).toBe(SAMPLE_PLAYERS_KEY);
  const key = valueOf(await requests.createPlayersLink("sample"));
  expect(key).not.toBe(SAMPLE_PLAYERS_KEY);
  expect(valueOf(await requests.getPlayersLink("sample"))).toBe(key);
  const closed = { connection: "closed", content: null, error: { code: "link_not_valid" } };
  expect(first.getSnapshot()).toMatchObject(closed);
  const second = open(key);
  await settled();
  expect(second.getSnapshot().connection).toBe("connected");
  expect(second.imageSource("sample-map")).toBeInstanceOf(Blob);
  valueOf(await requests.revokePlayersLink("sample"));
  expect(second.getSnapshot()).toMatchObject(closed);
  expect(second.imageSource("sample-map")).toBeUndefined();
  expect(valueOf(await requests.getPlayersLink("sample"))).toBeNull();
  for (const answer of [
    await requests.getPlayersLink("missing"),
    await requests.createPlayersLink("missing"),
    await requests.revokePlayersLink("missing"),
  ]) {
    expect(codeOf(answer)).toBe("not_found");
  }
});

test("a player has no campaigns", async () => {
  const { requests } = await setUp((data) => {
    for (const user of data.users) user.role = "player";
  });
  expect(codeOf(await requests.listCampaigns())).toBe("forbidden");
  expect(codeOf(await requests.createCampaign({ name: "Mine" }))).toBe("forbidden");
});

test("a new campaign takes an uploaded image as its first scene", async () => {
  const { backend, requests } = await setUp();
  const { id } = valueOf(await requests.createCampaign({ name: "New", distanceUnit: "feet" }));
  expect(valueOf(await requests.changeCampaign(id, { name: "Newer" }))).toEqual({
    id,
    name: "Newer",
    distanceUnit: "feet",
  });
  const inMetres = valueOf(await requests.changeCampaign(id, { distanceUnit: "metres" }));
  expect(inMetres).toMatchObject({ name: "Newer", distanceUnit: "metres" });
  const onProgress = vi.fn();
  const image = valueOf(await requests.uploadImage(id, "map", new Blob(["x"]), { onProgress }));
  expect(onProgress).toHaveBeenLastCalledWith(1);
  const table = backend.openGmTable(id);
  await open(table);
  const grid = { size: 5, offsetX: 0, offsetY: 0 };
  const result = await table.send({ type: "create_scene", name: "Cave", imageId: image.id, grid });
  const [sceneId] = valueOf(result).createdIds;
  expect(table.getSnapshot().content?.scenes).toMatchObject([
    { id: sceneId, image: { width: 20, height: 10 } },
  ]);
  valueOf(await requests.deleteCampaign(id));
  expect(table.getSnapshot().error?.code).toBe("not_found");
});

test("an upload can be cancelled or refused", async () => {
  const { data, requests } = await setUp();
  const file = new Blob(["x"]);
  const signal = AbortSignal.abort();
  expect(codeOf(await requests.uploadImage("sample", "map", file, { signal }))).toBe("cancelled");
  const other = createMemoryBackend(data, () => Promise.reject(new Error("not an image")));
  expect(codeOf(await other.requests.uploadImage("sample", "map", file))).toBe("unsupported_image");
});

test("what happens in play can be undone once, from any window", async () => {
  const { backend } = await setUp();
  const [first, second] = [backend.openGmTable("sample"), backend.openGmTable("sample")];
  await open(first);
  await open(second);
  const contentOf = (table: typeof first) => table.getSnapshot().content;
  // The first command also saves what the characters have in sight.
  valueOf(await first.send({ type: "set_players_screen_language", language: "it" }));
  const before = contentOf(first);
  expect(before?.exploration?.seen).toMatch(/[^A=]/);
  const creatureIds = before?.creatures.slice(0, 2).map(({ id }) => id) ?? [];
  valueOf(await first.send({ type: "apply_damage", creatureIds, amount: 2 }));
  valueOf(await first.send({ type: "apply_damage", creatureIds, amount: 1 }));
  for (const expected of [1, 0]) {
    const stepId = contentOf(second)?.lastStep?.id ?? 0;
    valueOf(await second.send({ type: "undo", stepId }));
    expect(codeOf(await first.send({ type: "undo", stepId }))).toBe("not_applicable");
    expect(contentOf(first)?.lastStep === undefined).toBe(expected === 0);
  }
  expect(contentOf(first)).toEqual(before);
});

test("a general tip is in the other campaigns too, until its campaign is deleted", async () => {
  const { backend, requests } = await setUp();
  const { id } = valueOf(await requests.createCampaign({ name: "Second" }));
  const sample = backend.openGmTable("sample");
  const second = backend.openGmTable(id);
  await open(sample);
  await open(second);
  const before = sample.getSnapshot().content?.otherGeneralTips ?? [];
  valueOf(await second.send({ type: "add_tip", tip: { scope: "general", text: "Share." } }));
  expect(sample.getSnapshot().content?.otherGeneralTips).toMatchObject([...before, { text: "Share." }]); // prettier-ignore
  valueOf(await requests.deleteCampaign(id));
  expect(sample.getSnapshot().content?.otherGeneralTips).toEqual(before);
});
