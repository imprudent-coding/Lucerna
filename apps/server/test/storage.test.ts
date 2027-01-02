import { spawn } from "node:child_process";
import { once } from "node:events";
import { statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, onTestFinished, test, vi } from "vitest";
import type { Campaign, Session } from "@lucerna/schema";
import { DATABASE_FILE, openDatabase, type Database } from "../src/database.ts";
import { MIGRATIONS } from "../src/migrations.ts";
import * as storage from "../src/storage/index.ts";
import {
  createCampaign,
  createUser,
  deleteCampaign,
  findUserByName,
  listCampaigns,
  listEntities,
  listUsers,
  loadGameState,
  loadTableState,
  readEntity,
  readRevision,
  readUser,
  saveChanges,
  updateUser,
  type CampaignRef,
  type Changes,
  type EntityKind,
} from "../src/storage/index.ts";
import { temporaryFolder } from "./helpers.ts";
import {
  campaign,
  creature,
  createFullCampaign,
  dump,
  effectOn,
  exploration,
  open,
  openWithTwoOwners,
  scene,
  session,
  template,
  token,
  user,
} from "./storage-fixtures.ts";
import storedByVersion2 from "./fixtures/version-2.json" with { type: "json" };
import storedByVersion6 from "./fixtures/version-6.json" with { type: "json" };

const KINDS: EntityKind[] = ["scenes", "creatures", "monsterTemplates", "tokens", "explorations"];

const error = (code: string) => expect.objectContaining({ name: "StorageError", code }) as Error;

/** What is written to the log of errors during the test. */
function captureErrors(): string[] {
  const lines: string[] = [];
  const spy = vi
    .spyOn(process.stderr, "write")
    .mockImplementation((text) => lines.push(String(text)) > 0);
  onTestFinished(() => spy.mockRestore());
  return lines;
}

/** Runs the code in another process, with `database` and `storage` ready. Resolves with its output. */
async function runElsewhere(folder: string, code: string): Promise<string> {
  const url = (file: string) =>
    JSON.stringify(pathToFileURL(path.join(import.meta.dirname, "../src", file)).href);
  const program = `
    import { openDatabase } from ${url("database.ts")};
    import * as storage from ${url("storage/index.ts")};
    const database = openDatabase(${JSON.stringify(folder)});
    ${code}`;
  const child = spawn(process.execPath, ["--input-type=module", "-e", program]);
  onTestFinished(() => void child.kill("SIGKILL"));
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => (output += chunk));
  }
  await once(child, "close");
  return output.trim();
}

// Migrations and stored data

test("a database of phase 1 keeps its installation", () => {
  const folder = temporaryFolder();
  const old = openDatabase(folder, MIGRATIONS.slice(0, 1));
  const installation = old.prepare("SELECT * FROM installation").all();
  expect(installation).toHaveLength(1);
  old.close();

  const database = open(folder);
  expect(database.prepare("SELECT * FROM installation").all()).toEqual(installation);
  createUser(database, user("u1"));
  expect(readUser(database, "u1")).toEqual(user("u1"));
});

type StoredRows = Record<string, ({ data: object } & Record<string, unknown>)[]>;

/** A database of an older version with these rows, left closed. */
function storeOld(version: number, stored: StoredRows): string {
  const folder = temporaryFolder();
  const old = openDatabase(folder, MIGRATIONS.slice(0, version));
  for (const [table, rows] of Object.entries(stored)) {
    for (const row of rows) {
      const values = Object.values({ ...row, data: JSON.stringify(row.data) });
      const columns = Object.keys(row);
      old
        .prepare(
          `INSERT INTO ${table} (${columns.join()}) VALUES (${columns.map(() => "?").join()})`,
        )
        .run(values);
    }
  }
  old.close();
  return folder;
}

// The files are what those versions wrote. Never change them: see docs/decisions/0012-storage.md.
test.each<[number, StoredRows, number, number[]]>([
  [2, storedByVersion2, 7, [2, 3, 1, 2, 1]],
  [6, storedByVersion6, 2, [2, 2, 1, 2, 1]],
])("what version %i of the database stored can still be read", (version, stored, saved, kinds) => {
  const folder = storeOld(version, stored);
  const errors = captureErrors();
  const database = open(folder);
  const ref = { ownerId: "u1", campaignId: "c1" };
  expect(listUsers(database).entities).toHaveLength(1);
  expect(listCampaigns(database, "u1").entities).toHaveLength(1);
  const counts = KINDS.map((kind) => listEntities(database, ref, kind).entities.length);
  expect(counts).toEqual(kinds);
  const { revision, state } = loadGameState(database, ref);
  expect(revision).toBe(saved);
  expect(state).toMatchObject({ scene: { id: "s1" }, exploration: { sceneId: "s1" } });
  expect(errors).toEqual([]);
});

test("a database of version 6 loses nothing, and what it stored can be saved again", () => {
  const database = open(storeOld(6, storedByVersion6));
  const ref = { ownerId: "u1", campaignId: "c1" };
  const dataOf = (table: keyof typeof storedByVersion6) =>
    storedByVersion6[table].map(({ data }) => data);
  const { revision, state } = loadTableState(database, ref);
  expect(state.campaign).toEqual(dataOf("campaigns")[0]);
  expect(state.scenes).toEqual(dataOf("scenes"));
  expect(state.creatures).toEqual(dataOf("creatures"));
  expect(state.monsterTemplates).toEqual(dataOf("monster_templates"));
  expect(state.tokens).toEqual(dataOf("tokens"));
  expect(state.explorations).toEqual(dataOf("explorations"));
  expect(state.session).toEqual({ ...dataOf("sessions")[0], knownCreatureIds: [] });
  expect(database.prepare("SELECT * FROM undo_steps").all()).toEqual([]);

  const { session, creatures, scenes, explorations } = state;
  saveChanges(database, ref, revision, { session, creatures, scenes, explorations });
  expect(loadTableState(database, ref)).toEqual({ revision: revision + 1, state });
});

test("the monsters seen and the scene to prepare must exist, and go away when deleted", () => {
  const { database, ada } = openWithTwoOwners();
  const { revision, state } = loadGameState(database, ada);
  const session = { ...state.session, knownCreatureIds: ["k1", "k3"], preparedSceneId: "s2" };
  for (const broken of [{ knownCreatureIds: ["gone"] }, { preparedSceneId: "gone" }]) {
    const changes = { session: { ...session, ...broken } };
    expect(() => saveChanges(database, ada, revision, changes)).toThrow(error("broken_reference"));
  }
  saveChanges(database, ada, revision, { session });
  saveChanges(database, ada, revision + 1, { deleted: { creatures: ["k3"], scenes: ["s2"] } });
  const after = loadGameState(database, ada).state.session;
  expect(after.knownCreatureIds).toEqual(["k1"]);
  expect(after.preparedSceneId).toBeUndefined();
  saveChanges(database, ada, revision + 2, { deleted: { scenes: ["s1"] } });
  expect(loadGameState(database, ada).state.session.knownCreatureIds).toEqual([]);
});

test("a migration can bring stored entities to a new schema", () => {
  const folder = temporaryFolder();
  const before = open(folder);
  const ref = { ownerId: "u1", campaignId: "c1" };
  createUser(before, user("u1"));
  createFullCampaign(before, ref);
  const entity = readEntity(before, ref, "creatures", "k1");
  // As if the schema had called this field `armor` until now.
  before.exec(
    "UPDATE creatures SET data = json_remove(json_set(data, '$.armor', data -> '$.armorClass'), '$.armorClass')",
  );
  const errors = captureErrors();
  expect(listEntities(before, ref, "creatures").unreadable).toEqual(["k1", "k2", "k3"]);
  expect(errors).toHaveLength(3);

  const rename = {
    name: "rename",
    sql: "UPDATE creatures SET data = json_remove(json_set(data, '$.armorClass', data -> '$.armor'), '$.armor')",
  };
  const after = open(folder, [...MIGRATIONS, rename]);
  expect(readEntity(after, ref, "creatures", "k1")).toEqual(entity);
  expect(listEntities(after, ref, "creatures").unreadable).toEqual([]);
});

test("a stored entity without a new field with a default is completed when read", () => {
  const { database, ada } = openWithTwoOwners();
  const before = readEntity(database, ada, "creatures", "k1");
  database.exec("UPDATE creatures SET data = json_remove(data, '$.quickCards') WHERE id = 'k1'");
  expect(readEntity(database, ada, "creatures", "k1")).toEqual(before);
});

test("an entity that is not valid gives an error and a log without its content, and stays", () => {
  const { database, ada } = openWithTwoOwners();
  const breakRow = (table: string, id: string, change: string) =>
    database.exec(`UPDATE ${table} SET data = ${change} WHERE id = '${id}'`);
  breakRow("users", "ada", "json_set(data, '$.role', 'secret role')");
  breakRow("campaigns", ada.campaignId, "json_set(data, '$.unexpected', 'secret')");
  breakRow("creatures", "k1", "json_set(data, '$.hitPoints.current', 'secret')");
  database.pragma("ignore_check_constraints = ON");
  breakRow("creatures", "k2", "'secret, not JSON'");
  const before = dump(database);
  const errors = captureErrors();

  const unreadable = error("unreadable_entity");
  expect(() => readUser(database, "ada")).toThrow(unreadable);
  expect(() => findUserByName(database, "ada")).toThrow(unreadable);
  expect(() => loadGameState(database, ada)).toThrow(unreadable);
  expect(() => readEntity(database, ada, "creatures", "k1")).toThrow(unreadable);
  expect(() => readEntity(database, ada, "creatures", "k2")).toThrow(unreadable);
  expect(errors.map((line) => JSON.parse(line) as unknown)).toMatchObject([
    { level: "error", table: "users", id: "ada", problems: "invalid_value at /role" },
    { table: "users", id: "ada" },
    { table: "campaigns", id: ada.campaignId },
    { table: "creatures", id: "k1", problems: "wrong_type at /hitPoints/current" },
    { table: "creatures", id: "k2", problems: "not JSON" },
  ]);

  // In the lists it is named, and does not hide the others.
  expect(listUsers(database)).toEqual({ entities: [user("bob")], unreadable: ["ada"] });
  expect(listCampaigns(database, "ada")).toEqual({ entities: [], unreadable: [ada.campaignId] });
  const creatures = listEntities(database, ada, "creatures");
  expect(creatures.entities.map(({ id }) => id)).toEqual(["k3"]);
  expect(creatures.unreadable).toEqual(["k1", "k2"]);

  expect(errors.join()).not.toMatch(/secret/);
  expect(dump(database)).toEqual(before);
});

test("a campaign that cannot be read does not block another one of the same owner", () => {
  const { database, ada } = openWithTwoOwners();
  const second = { ...ada, campaignId: "second" };
  createFullCampaign(database, second);
  const tips = (ref: CampaignRef) => loadGameState(database, ref).state.otherGeneralTips;
  expect(tips(second)).toEqual([
    { id: "t1", scope: "general", text: "General tip of ada-campaign" },
  ]);
  database.exec(
    "UPDATE campaigns SET data = json_remove(data, '$.name') WHERE id = 'ada-campaign'",
  );
  const errors = captureErrors();
  expect(tips(second)).toEqual([]);
  expect(errors).toHaveLength(1);
});

// Users

test("users: create, read, update, list", () => {
  const database = open();
  const ada = createUser(database, { ...user("u1", "  Ada "), language: "it" });
  expect(ada.name).toBe("Ada");
  createUser(database, user("u2", "bob"));
  updateUser(database, "u1", (current) => ({ ...current, name: "Zoë", disabled: true }));
  expect(readUser(database, "u1")).toEqual({ ...ada, name: "Zoë", disabled: true });
  expect(readUser(database, "missing")).toBeUndefined();
  expect(findUserByName(database, "ada")).toBeUndefined();
  expect(listUsers(database).entities.map(({ id }) => id)).toEqual(["u2", "u1"]);
  expect(() => updateUser(database, "missing", (current) => current)).toThrow(error("not_found"));
  expect(() => createUser(database, user("u3", " "))).toThrow(error("invalid_entity"));
});

test.each([
  ["Ada", "aDA"],
  ["Zoë", "ZOE\u0308"],
  ["Straße", "STRASSE"],
  ["Weiß", "WEIẞ"],
  ["WEIẞ", "weiss"],
  ["ΟΔΟΣ", "οδος"],
  ["İpek", "i\u0307PEK"],
  ["Ada", "Ａｄａ"],
  ["Ada Bell", "ada\u00a0  bell"],
  ["Ada", "A\u200bda"],
])("the user names %j and %j are the same", (name, other) => {
  const database = open();
  createUser(database, user("u1", name));
  createUser(database, user("u2", "Somebody else"));
  const rename = (id: string, to: string) =>
    updateUser(database, id, (current) => ({ ...current, name: to }));
  expect(findUserByName(database, other)?.id).toBe("u1");
  expect(() => createUser(database, user("u3", other))).toThrow(error("already_exists"));
  expect(() => rename("u2", other)).toThrow(error("already_exists"));
  // Changing only the case of one's own name is fine.
  expect(rename("u1", other).id).toBe("u1");
  expect(listUsers(database).entities).toHaveLength(2);
});

test("changing a user starts from what is stored, and a change that fails does nothing", () => {
  const database = open();
  createUser(database, user("u1"));
  updateUser(database, "u1", (current) => ({ ...current, disabled: true }));
  updateUser(database, "u1", (current) => ({ ...current, language: "it" }));
  const expected = { ...user("u1"), disabled: true, language: "it" };
  expect(readUser(database, "u1")).toEqual(expected);

  const refused = error("broken_reference");
  expect(() => updateUser(database, "u1", () => user("u2"))).toThrow(refused);
  const invalid = error("invalid_entity");
  expect(() => updateUser(database, "u1", () => user("u1", ""))).toThrow(invalid);
  expect(readUser(database, "u1")).toEqual(expected);
});

test("names that only look alike are different", () => {
  const database = open();
  createUser(database, user("u1", "Zoe"));
  createUser(database, user("u2", "Zoë"));
  expect(findUserByName(database, "ZOË")?.id).toBe("u2");
});

// Campaigns

test("a new campaign can be loaded at once", () => {
  const database = open();
  const ref = { ownerId: "u1", campaignId: "c1" };
  createUser(database, user("u1"));
  createCampaign(database, campaign(ref), session("c1"));
  expect(loadGameState(database, ref)).toEqual({
    revision: 0,
    state: {
      campaign: campaign(ref),
      otherGeneralTips: [],
      session: session("c1"),
      tokens: [],
      creatures: [],
    },
  });
  expect(() => createCampaign(database, campaign(ref), session("c1"))).toThrow(
    error("already_exists"),
  );
});

test("a campaign is not created by half", () => {
  const database = open();
  const ref = { ownerId: "u1", campaignId: "c1" };
  const broken = error("broken_reference");
  expect(() => createCampaign(database, campaign(ref), session("c1"))).toThrow(broken);
  createUser(database, user("u1"));
  const wrongSessions: Session[] = [
    session("other"),
    { ...session("c1"), sceneId: "missing" },
    { ...session("c1"), initiative: [{ creatureId: "missing", result: null }] },
  ];
  for (const wrong of wrongSessions) {
    expect(() => createCampaign(database, campaign(ref), wrong)).toThrow(broken);
  }
  expect(listCampaigns(database, "u1").entities).toEqual([]);
});

test("what is saved is read again after a restart", () => {
  const folder = temporaryFolder();
  const ref = { ownerId: "u1", campaignId: "c1" };
  const first = openDatabase(folder);
  createUser(first, user("u1"));
  createFullCampaign(first, ref);
  const before = loadGameState(first, ref);
  const content = dump(first);
  first.close();

  const second = open(folder);
  expect(dump(second)).toEqual(content);
  expect(loadGameState(second, ref)).toEqual(before);
  expect(before.revision).toBe(1);
  expect(before.state.scene).toEqual({
    ...scene("c1", "s1"),
    effects: [effectOn("e1", "k1"), effectOn("e2", "k2")],
  });
  expect(before.state.creatures).toEqual(["k1", "k2", "k3"].map((id) => creature("c1", id)));
  expect(before.state.tokens).toHaveLength(6);
  expect(before.state.exploration).toEqual(exploration("s1"));
  expect(readEntity(second, ref, "monsterTemplates", "m1")).toEqual(template("c1", "m1"));
  expect(readEntity(second, ref, "explorations", "s2")).toEqual(exploration("s2"));
});

// Changes

test("a command creates, changes and deletes together, and the revision grows by one", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const moved = { ...token("s1-k1", "s1", "k1"), position: [300, 200] as [number, number] };
  const created = creature(ada.campaignId, "k4");
  const result = saveChanges(database, ada, 1, {
    // Their order does not matter: the token is of the new creature.
    tokens: [moved, token("new", "s2", "k4")],
    creatures: [created],
    deleted: { monsterTemplates: ["m1"], tokens: ["s1-k3"] },
  });
  expect(result).toEqual({
    revision: 2,
    otherCampaigns: [],
    changes: {
      campaign: undefined,
      session: undefined,
      scenes: [],
      creatures: [created],
      monsterTemplates: [],
      tokens: [moved, token("new", "s2", "k4")],
      explorations: [],
      deleted: {
        scenes: [],
        creatures: [],
        monsterTemplates: ["m1"],
        tokens: ["s1-k3"],
        explorations: [],
      },
    },
  });
  const { revision, state } = loadGameState(database, ada);
  expect(revision).toBe(2);
  expect(state.tokens.map(({ id }) => id)).toEqual([
    "s1-k1",
    "s1-k2",
    "s2-k1",
    "s2-k2",
    "s2-k3",
    "new",
  ]);
  expect(state.tokens[0]).toEqual(moved);
  expect(state.creatures).toHaveLength(4);
  expect(listEntities(database, ada, "monsterTemplates").entities).toEqual([]);
  expect(readRevision(database, bob)).toBe(1);
});

test("changes computed from an old revision are refused", () => {
  const { database, ada } = openWithTwoOwners();
  const changes = { deleted: { tokens: ["s1-k1"] } };
  for (const revision of [0, 2]) {
    expect(() => saveChanges(database, ada, revision, changes)).toThrow(error("stale"));
  }
  expect(saveChanges(database, ada, 1, changes).revision).toBe(2);
});

test("a command that fails half-way leaves everything as it was", () => {
  const { database, ada } = openWithTwoOwners();
  const c = ada.campaignId;
  const good: Changes = {
    campaign: { ...campaign(ada), name: "Changed" },
    creatures: [creature(c, "k9")],
    tokens: [token("t9", "s1", "k9")],
  };
  const failures: [string, Changes][] = [
    ["broken_reference", { ...good, tokens: [token("t9", "s1", "missing")] }],
    ["broken_reference", { ...good, tokens: [token("t9", "missing", "k9")] }],
    ["broken_reference", { ...good, explorations: [exploration("missing")] }],
    ["broken_reference", { ...good, session: { ...session(c), sceneId: "missing" } }],
    [
      "broken_reference",
      { ...good, session: { ...session(c), initiative: [{ creatureId: "missing", result: 1 }] } },
    ],
    [
      "broken_reference",
      { ...good, scenes: [{ ...scene(c, "s9"), effects: [effectOn("e", "missing")] }] },
    ],
    [
      "broken_reference",
      {
        ...good,
        campaign: {
          ...campaign(ada),
          tips: [{ id: "t", scope: "scene", sceneId: "missing", text: "?" }],
        },
      },
    ],
    ["broken_reference", { ...good, campaign: { ...campaign(ada), ownerId: "bob" } }],
    ["broken_reference", { ...good, campaign: { ...campaign(ada), id: "other" } }],
    ["already_exists", { ...good, session: { ...session(c), id: "second-session" } }],
    ["invalid_entity", { ...good, tokens: [{ ...token("t9", "s1", "k9"), size: -1 }] }],
    ["invalid_entity", { ...good, creatures: [creature(c, "k9"), creature(c, "k9")] }],
    ["invalid_entity", { ...good, explorations: [exploration("s1"), exploration("s1")] }],
    ["not_found", { ...good, deleted: { creatures: ["k1", "missing"] } }],
  ];
  const before = dump(database);
  for (const [code, changes] of failures) {
    expect(() => saveChanges(database, ada, 1, changes)).toThrow(error(code));
    expect(dump(database)).toEqual(before);
  }
  expect(saveChanges(database, ada, 1, good).revision).toBe(2);
});

test("an error of the database itself also undoes everything", () => {
  const { database, ada } = openWithTwoOwners();
  const before = dump(database);
  database.exec(`CREATE TEMP TRIGGER full BEFORE UPDATE OF revision ON campaigns
    BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
  const deleted = { scenes: ["s1"], creatures: ["k1"] };
  expect(() => saveChanges(database, ada, 1, { deleted })).toThrow(/disk full/);
  expect(dump(database)).toEqual(before);
});

// Deletion

test("deleting a scene removes what belongs to it and every reference", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const other = loadGameState(database, bob);
  const { changes } = saveChanges(database, ada, 1, { deleted: { scenes: ["s1"] } });
  expect(changes.deleted).toEqual({
    scenes: ["s1"],
    creatures: [],
    monsterTemplates: [],
    tokens: ["s1-k1", "s1-k2", "s1-k3"],
    explorations: ["s1"],
  });

  const { state } = loadGameState(database, ada);
  expect(changes.session).toEqual(state.session);
  expect(changes.campaign).toEqual(state.campaign);
  expect(state.session.sceneId).toBeUndefined();
  expect(state.session.turn).toEqual({ round: 3, creatureId: "k2" });
  expect(state.scene).toBeUndefined();
  expect(state.exploration).toBeUndefined();
  expect(state.tokens.map(({ id }) => id)).toEqual(["s2-k1", "s2-k2", "s2-k3"]);
  expect(state.campaign.tips.map(({ id }) => id)).toEqual(["t1", "t2", "t4"]);
  expect(readEntity(database, ada, "explorations", "s1")).toBeUndefined();
  expect(loadGameState(database, bob)).toEqual(other);
});

test("deleting a scene that is not shown does not touch the session", () => {
  const { database, ada } = openWithTwoOwners();
  const before = loadGameState(database, ada).state.session;
  const { changes } = saveChanges(database, ada, 1, { deleted: { scenes: ["s2"] } });
  expect(changes.session).toBeUndefined();
  expect(loadGameState(database, ada).state.session).toEqual(before);
});

test("deleting a creature removes its tokens, its effects and its place in the initiative", () => {
  const { database, ada } = openWithTwoOwners();
  const { changes } = saveChanges(database, ada, 1, { deleted: { creatures: ["k1"] } });
  expect(changes.deleted.tokens).toEqual(["s1-k1", "s2-k1"]);
  expect(changes.scenes.map(({ id }) => id)).toEqual(["s1", "s2"]);
  expect(changes.campaign).toBeUndefined();

  const { state } = loadGameState(database, ada);
  expect(state.creatures.map(({ id }) => id)).toEqual(["k2", "k3"]);
  expect(state.session.initiative.map(({ creatureId }) => creatureId)).toEqual(["k2", "k3"]);
  expect(state.session.turn).toEqual({ round: 3, creatureId: "k2" });
  expect(state.scene?.effects.map(({ id }) => id)).toEqual(["e2"]);
  expect(changes.scenes[0]).toEqual(state.scene);
});

/** In the first campaign. Only the scene `s1` can be read after this. */
function damageScene(database: Database, { campaignId }: CampaignRef): void {
  database.pragma("ignore_check_constraints = ON");
  database
    .prepare("UPDATE scenes SET data = 'not JSON' WHERE id = 's2' AND campaign_id = ?")
    .run(campaignId);
  database.pragma("ignore_check_constraints = OFF");
}

test("a damaged scene does not block the deletion of other scenes, nor its own", () => {
  const { database, ada } = openWithTwoOwners();
  damageScene(database, ada);
  const errors = captureErrors();
  saveChanges(database, ada, 1, { deleted: { scenes: ["s1"] } });
  // Together with a creature that its effects could follow.
  saveChanges(database, ada, 2, { deleted: { scenes: ["s2"], creatures: ["k1"] } });
  expect(listEntities(database, ada, "scenes")).toEqual({ entities: [], unreadable: [] });
  expect(loadGameState(database, ada).state.campaign.tips.map(({ id }) => id)).toEqual([
    "t1",
    "t2",
  ]);
  expect(errors).toEqual([]);
});

test("deleting a creature that a damaged scene could refer to fails, and names the scene", () => {
  const { database, ada } = openWithTwoOwners();
  damageScene(database, ada);
  const before = dump(database);
  const errors = captureErrors();
  expect(() => saveChanges(database, ada, 1, { deleted: { creatures: ["k1"] } })).toThrow(
    error("unreadable_entity"),
  );
  expect(errors.map((line) => JSON.parse(line) as unknown)).toMatchObject([
    { table: "scenes", id: "s2", problems: "not JSON" },
  ]);
  expect(dump(database)).toEqual(before);
});

test.each([
  [["k2"], { round: 3, creatureId: "k3" }],
  [["k2", "k3"], { round: 4, creatureId: "k1" }],
  [["k1", "k2"], { round: 3, creatureId: "k3" }],
  [["k1", "k2", "k3"], undefined],
])("when %j are deleted during the turn of k2, the turn is %j", (creatures, turn) => {
  const { database, ada } = openWithTwoOwners();
  saveChanges(database, ada, 1, { deleted: { creatures } });
  expect(loadGameState(database, ada).state.session.turn).toEqual(turn);
});

test("a command that saves and deletes the same things deletes them", () => {
  const { database, ada } = openWithTwoOwners();
  const c = ada.campaignId;
  const { changes } = saveChanges(database, ada, 1, {
    scenes: [{ ...scene(c, "s1"), effects: [effectOn("e1", "k1")] }, scene(c, "s2")],
    creatures: [creature(c, "k1")],
    monsterTemplates: [template(c, "m1")],
    tokens: [token("t9", "s1", "k2"), token("t8", "s2", "k2")],
    explorations: [exploration("s1")],
    session: { ...session(c), sceneId: "s1" },
    deleted: { scenes: ["s1"], creatures: ["k1", "k1"], monsterTemplates: ["m1"] },
  });
  expect(changes.scenes.map(({ id }) => id)).toEqual(["s2"]);
  expect(changes.creatures).toEqual([]);
  expect(changes.monsterTemplates).toEqual([]);
  expect(changes.tokens.map(({ id }) => id)).toEqual(["t8"]);
  expect(changes.explorations).toEqual([]);
  expect(changes.session).toEqual(loadGameState(database, ada).state.session);
  expect(changes.deleted.tokens).toContain("t9");
  expect(readEntity(database, ada, "scenes", "s1")).toBeUndefined();
});

test("deleting a campaign leaves nothing of it", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const other = loadGameState(database, bob);
  deleteCampaign(database, ada);
  const { users, installation, ...tables } = dump(database);
  expect(users).toHaveLength(2);
  expect(installation).toHaveLength(1);
  expect(JSON.stringify(tables)).not.toContain(ada.campaignId);
  expect(tables.tokens).toHaveLength(6);
  expect(loadGameState(database, bob)).toEqual(other);
  expect(database.pragma("foreign_key_check")).toEqual([]);
});

// General tips, which are in the state of every campaign of the owner

test("changing general tips raises the revision of every campaign that shows them", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const second = { ...ada, campaignId: "second" };
  const general = (text: string) => ({ id: "g1", scope: "general" as const, text });
  const revisions = () => [ada, second, bob].map((ref) => readRevision(database, ref));

  const created = createCampaign(database, campaign(second), session("second"));
  expect(created.otherCampaigns).toEqual([]);
  expect(revisions()).toEqual([1, 0, 1]);

  const save = (baseRevision: number, changes: Partial<Campaign>) =>
    saveChanges(database, second, baseRevision, { campaign: { ...campaign(second), ...changes } });
  const other = (revision: number) => [{ campaignId: ada.campaignId, revision }];
  expect(save(0, { tips: [general("One")] }).otherCampaigns).toEqual(other(2));
  expect(loadGameState(database, ada).state.otherGeneralTips).toEqual([general("One")]);
  expect(save(1, { tips: [general("Two")] }).otherCampaigns).toEqual(other(3));
  // Nothing that the others show.
  const tips = [general("Two"), { id: "c1", scope: "campaign" as const, text: "Here" }];
  expect(save(2, { name: "Renamed", tips }).otherCampaigns).toEqual([]);
  expect(revisions()).toEqual([3, 3, 1]);

  expect(() => saveChanges(database, ada, 1, {})).toThrow(error("stale"));
  expect(deleteCampaign(database, second).otherCampaigns).toEqual(other(4));
  expect(loadGameState(database, ada).state.otherGeneralTips).toEqual([]);

  const again = createCampaign(
    database,
    { ...campaign(second), tips: [general("Three")] },
    session("second"),
  );
  expect(again.otherCampaigns).toEqual(other(5));
  expect(readRevision(database, bob)).toBe(1);
});

test("a campaign that cannot be read does not stop changes of general tips, and can be deleted", () => {
  const { database, ada } = openWithTwoOwners();
  const second = { ...ada, campaignId: "second" };
  createCampaign(database, campaign(second), session("second"));
  database.exec("UPDATE campaigns SET data = json_remove(data, '$.name') WHERE id = 'second'");
  captureErrors();
  const noTips = { campaign: campaign(ada) };
  expect(saveChanges(database, ada, 1, noTips).otherCampaigns).toEqual([
    { campaignId: "second", revision: 1 },
  ]);
  expect(deleteCampaign(database, second).otherCampaigns).toEqual([]);
  expect(listCampaigns(database, "ada").unreadable).toEqual([]);
});

test("the whole table is read with its lists, or not at all", () => {
  const { database, ada } = openWithTwoOwners();
  const { revision, state } = storage.loadTableState(database, ada);
  expect(revision).toBe(1);
  expect(state).toMatchObject(loadGameState(database, ada).state);
  expect(state.scenes.map(({ id }) => id)).toEqual(["s1", "s2"]);
  expect(state.explorations).toHaveLength(2);
  expect(state.monsterTemplates).toEqual([template(ada.campaignId, "m1")]);
  expect(state.scene).toBe(state.scenes[0]);
  expect(state.exploration).toBe(state.explorations[0]);

  // Not the one shown, which `loadGameState` would notice.
  database.exec("UPDATE scenes SET data = json_remove(data, '$.name') WHERE id = 's2'");
  captureErrors();
  expect(() => storage.loadTableState(database, ada)).toThrow(error("unreadable_entity"));
});

// Ownership

/** One call for each function of the module that works on a campaign. */
const CAMPAIGN_CALLS: Record<string, (...args: Parameters<typeof readRevision>) => unknown> = {
  readRevision,
  loadGameState,
  loadTableState: storage.loadTableState,
  readLastSteps: (database, ref) => storage.readLastSteps(database, ref, 1),
  deleteCampaign,
  readEntity: (database, ref) => readEntity(database, ref, "scenes", "s1"),
  listEntities: (database, ref) => listEntities(database, ref, "creatures"),
  saveChanges: (database, ref) => saveChanges(database, ref, 1, { deleted: { tokens: ["s1-k1"] } }),
  changeCampaign: (database, ref) => storage.changeCampaign(database, ref, { name: "New name" }),
  readPlayersLink: storage.readPlayersLink,
  createPlayersLink: storage.createPlayersLink,
  deletePlayersLink: storage.deletePlayersLink,
  findImage: (database, ref) => storage.findImage(database, ref, "i1"),
  createImage: (database, ref) =>
    storage.createImage(database, ref, {
      id: "i1",
      campaignId: ref.campaignId,
      kind: "map",
      format: "jpeg",
      name: "",
      width: 1,
      height: 1,
      bytes: 1,
    }),
};
/** Without a campaign to check, as their own tests show. */
const OTHER_EXPORTS = [
  "StorageError",
  "createUser",
  "updateUser",
  "readUser",
  "findUserByName",
  "listUsers",
  "createCampaign",
  "listCampaigns",
  "createFirstAdministrator",
  "hasAdministrator",
  "nameKey",
  "createLogin",
  "findLogin",
  "endLogin",
  "endLoginsOf",
  "endExcessLogins",
  "isLogin",
  "isDeviceOf",
  "rememberDevice",
  "setPassword",
  "LOGIN_DURATION_MS",
  "MAX_LOGINS",
  "MAX_DEVICES",
  "listImageIds",
  "releaseUnusedImages",
  "findPlayersLink",
  "findPlayersLinkById",
  "isPlayersKey",
];

test("a user has a fixed number of known browsers, and the one used least recently is forgotten", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const bobs = storage.rememberDevice(database, bob.ownerId);
  const tokens = Array.from({ length: storage.MAX_DEVICES }, () =>
    storage.rememberDevice(database, ada.ownerId),
  );
  // Used again, so it is no longer the oldest.
  expect(storage.rememberDevice(database, ada.ownerId, tokens[0])).toBe(tokens[0]);
  const last = storage.rememberDevice(database, ada.ownerId);
  const isKnown = (token = "") => storage.isDeviceOf(database, ada.ownerId, token);
  expect([tokens[0], tokens[1], tokens[2], last, bobs].map(isKnown)).toEqual([true, false, true, true, false]); // prettier-ignore
  expect(storage.isDeviceOf(database, bob.ownerId, bobs)).toBe(true);
  const stored = JSON.stringify(database.prepare("SELECT * FROM devices").all());
  expect(stored).not.toContain(last);
  storage.setPassword(database, ada.ownerId, "new");
  expect([...tokens, last].some(isKnown)).toBe(false);
  expect(storage.isDeviceOf(database, bob.ownerId, bobs)).toBe(true);
});

test("the ownership tests cover every function", () => {
  expect([...Object.keys(CAMPAIGN_CALLS), ...OTHER_EXPORTS].sort()).toEqual(
    Object.keys(storage).sort(),
  );
});

test.each(Object.entries(CAMPAIGN_CALLS))(
  "%s treats a campaign of another owner as missing",
  (_name, call) => {
    const { database, ada, bob } = openWithTwoOwners();
    const before = dump(database);
    const wrong: CampaignRef[] = [
      { ownerId: ada.ownerId, campaignId: bob.campaignId },
      { ownerId: bob.ownerId, campaignId: ada.campaignId },
      { ownerId: ada.ownerId, campaignId: "missing" },
      { ownerId: "missing", campaignId: ada.campaignId },
    ];
    for (const ref of wrong) expect(() => call(database, ref)).toThrow(error("not_found"));
    expect(dump(database)).toEqual(before);
    expect(() => call(database, ada)).not.toThrow();
  },
);

test("campaigns are listed by owner", () => {
  const { database, ada } = openWithTwoOwners();
  createCampaign(database, campaign({ ...ada, campaignId: "a-second" }), session("a-second"));
  const ids = (ownerId: string) =>
    listCampaigns(database, ownerId).entities.map((entity) => entity.id);
  expect(ids("ada")).toEqual(["ada-campaign", "a-second"]);
  expect(ids("bob")).toEqual(["bob-campaign"]);
  expect(ids("missing")).toEqual([]);
});

test("nothing of another campaign can be read, changed or deleted, even by its owner", () => {
  const { database, ada } = openWithTwoOwners();
  // Of the same owner, with an entity of each kind that the first campaign does not have.
  const second = { ...ada, campaignId: "second" };
  const c = second.campaignId;
  createCampaign(database, campaign(second), session(c));
  saveChanges(database, second, 0, {
    scenes: [scene(c, "only-second")],
    creatures: [creature(c, "only-second")],
    monsterTemplates: [template(c, "only-second")],
    tokens: [token("only-second", "only-second", "only-second")],
    explorations: [exploration("only-second")],
  });
  const before = dump(database);

  for (const kind of KINDS) {
    expect(readEntity(database, ada, kind, "only-second")).toBeUndefined();
    expect(readEntity(database, second, kind, "only-second")).toBeDefined();
    expect(JSON.stringify(listEntities(database, ada, kind))).not.toContain("only-second");
    const deleted = { [kind]: ["only-second"] };
    expect(() => saveChanges(database, ada, 1, { deleted })).toThrow(error("not_found"));
  }
  const intruders: Changes[] = [
    { campaign: campaign(second) },
    { session: session(c) },
    { scenes: [scene(c, "only-second")] },
    { creatures: [creature(c, "only-second")] },
    { monsterTemplates: [template(c, "only-second")] },
    { tokens: [token("only-second", "only-second", "only-second")] },
    { tokens: [token("only-second", "s1", "only-second")] },
    { explorations: [exploration("only-second")] },
    { session: { ...session(ada.campaignId), sceneId: "only-second" } },
  ];
  for (const changes of intruders) {
    expect(() => saveChanges(database, ada, 1, changes)).toThrow(error("broken_reference"));
  }
  expect(dump(database)).toEqual(before);
});

test("an id used in two campaigns is two entities", () => {
  const { database, ada, bob } = openWithTwoOwners();
  const other = loadGameState(database, bob);
  saveChanges(database, ada, 1, {
    creatures: [{ ...creature(ada.campaignId, "k1"), name: "Changed" }],
    deleted: { creatures: ["k2"], scenes: ["s2"] },
  });
  expect(readEntity(database, ada, "creatures", "k1")?.name).toBe("Changed");
  expect(loadGameState(database, bob)).toEqual(other);
});

// Processes and size

test("processes that save together lose nothing", async () => {
  const folder = temporaryFolder();
  const { database, ada } = openWithTwoOwners(folder);
  const outputs = await Promise.all(
    ["a", "b", "c"].map((name) =>
      runElsewhere(
        folder,
        `
        const ref = ${JSON.stringify(ada)};
        for (let count = 0; count < 20; ) {
          const { revision, state } = storage.loadGameState(database, ref);
          const token = { ...state.tokens[0], id: "${name}" + count };
          // Each one also adds a hit point, which is lost if two start from the same state.
          const creature = { ...state.creatures[0] };
          creature.hitPoints = { ...creature.hitPoints, temporary: creature.hitPoints.temporary + 1 };
          try {
            storage.saveChanges(database, ref, revision, { tokens: [token], creatures: [creature] });
            count++;
          } catch (error) {
            if (error.code !== "stale") throw error;
          }
        }
        console.log("done");`,
      ),
    ),
  );
  expect(outputs).toEqual(["done", "done", "done"]);
  const { revision, state } = loadGameState(database, ada);
  expect(revision).toBe(61);
  expect(state.tokens).toHaveLength(66);
  expect(state.creatures[0]?.hitPoints.temporary).toBe(60);
}, 30_000);

test("a process killed during a command keeps the ones before and nothing of that one", async () => {
  const folder = temporaryFolder();
  const first = openDatabase(folder);
  const ref = { ownerId: "u1", campaignId: "c1" };
  createUser(first, user("u1"));
  createFullCampaign(first, ref);
  first.close();

  await runElsewhere(
    folder,
    `
    const ref = ${JSON.stringify(ref)};
    storage.saveChanges(database, ref, 1, { deleted: { creatures: ["k1"] } });
    database.function("die", () => process.kill(process.pid, "SIGKILL"));
    database.exec("CREATE TEMP TRIGGER die BEFORE UPDATE OF revision ON campaigns BEGIN SELECT die(); END");
    storage.saveChanges(database, ref, 2, { deleted: { creatures: ["k2"] } });`,
  );
  const { revision, state } = loadGameState(open(folder), ref);
  expect(revision).toBe(2);
  expect(state.creatures.map(({ id }) => id)).toEqual(["k2", "k3"]);
  expect(state.tokens).toHaveLength(4);
});

test("moving a token writes a few pages, however large the campaign is", () => {
  const folder = temporaryFolder();
  const { database, ada } = openWithTwoOwners(folder);
  const c = ada.campaignId;
  const walls = Array.from({ length: 5_000 }, (_, index) => ({
    id: `wall-${index}`,
    points: [[0, 0], [index % 1000, 800]] as [number, number][], // prettier-ignore
  }));
  saveChanges(database, ada, 1, {
    campaign: { ...campaign(ada), gmNotes: "x".repeat(20_000) },
    scenes: [{ ...scene(c, "s1"), walls }],
  });
  // Empties the log, where SQLite then writes each page that changes.
  database.pragma("wal_checkpoint(TRUNCATE)");
  const log = path.join(folder, `${DATABASE_FILE}-wal`);
  expect(statSync(log).size).toBe(0);
  saveChanges(database, ada, 2, {
    tokens: [{ ...token("s1-k1", "s1", "k1"), position: [1.5, 2] }],
  });
  expect(statSync(log).size).toBeGreaterThan(0);
  expect(statSync(log).size).toBeLessThan(10 * 4_200);
});
