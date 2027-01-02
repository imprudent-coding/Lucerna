import { onTestFinished } from "vitest";
import type {
  Campaign,
  Creature,
  Exploration,
  MonsterTemplate,
  Scene,
  Session,
  Token,
  User,
} from "@lucerna/schema";
import { openDatabase, type Database } from "../src/database.ts";
import type { Migration } from "../src/migrations.ts";
import { createCampaign, createUser, saveChanges, type CampaignRef } from "../src/storage/index.ts";
import { temporaryFolder } from "./helpers.ts";

export function open(folder = temporaryFolder(), migrations?: readonly Migration[]): Database {
  const database = openDatabase(folder, migrations);
  onTestFinished(() => void database.close());
  return database;
}

export const user = (id: string, name = id): User => ({
  id,
  name,
  role: "gm",
  disabled: false,
  passwordHash: "hash",
});

export const campaign = ({ campaignId, ownerId }: CampaignRef): Campaign => ({
  id: campaignId,
  ownerId,
  name: `Campaign ${campaignId}`,
  gmNotes: "",
  distanceUnit: "metres",
  tips: [],
  showWounded: false,
});

export const session = (campaignId: string): Session => ({
  id: "session",
  campaignId,
  visionMode: "party",
  initiative: [],
  knownCreatureIds: [],
  curtain: { lowered: false },
  playersScreenLanguage: "it",
});

export const scene = (campaignId: string, id: string): Scene => ({
  id,
  campaignId,
  name: `Scene ${id}`,
  gmNotes: "",
  image: { fileId: "map", width: 1000, height: 800 },
  grid: { size: 100, offsetX: 0, offsetY: 0 },
  ambientLight: "day",
  walls: [{ id: "w1", points: [[0, 0], [100, 100.5]] }], // prettier-ignore
  openings: [],
  lights: [],
  zones: [],
  effects: [],
});

export const effectOn = (id: string, creatureId: string): Scene["effects"][number] => ({
  id,
  type: "light",
  position: [10, 10],
  shape: { type: "circle", radius: 4 },
  duration: { type: "until_removed" },
  attachedCreatureId: creatureId,
  dim: 4,
  color: "#ffffff",
});

const stats = (campaignId: string, id: string) => ({
  id,
  campaignId,
  name: `Name of ${id}`,
  gmNotes: "Line one\nLine two: \u{1f409} 'quoted' \"twice\"",
  armorClass: 12,
  speed: 6,
  darkvision: 12,
  size: 1,
  initiativeBonus: -1,
  quickCards: [],
  appearances: [{ id: "a1", name: "Usual", imageId: "portrait" }],
  defaultAppearanceId: "a1",
});

export const creature = (campaignId: string, id: string): Creature => ({
  ...stats(campaignId, id),
  kind: "monster",
  hitPoints: { current: 7, max: 11, temporary: 0 },
  markers: [{ type: "condition", condition: "prone", visibility: "everyone" }],
  activeAppearanceId: "a1",
});

export const template = (campaignId: string, id: string): MonsterTemplate => ({
  ...stats(campaignId, id),
  maxHitPoints: 11,
});

export const token = (id: string, sceneId: string, creatureId: string): Token => ({
  id,
  sceneId,
  creatureId,
  position: [105, 105.5],
  size: 1,
  hidden: false,
  controlledBy: [],
});

export const exploration = (sceneId: string): Exploration => ({
  sceneId,
  cellSize: 20,
  columns: 5,
  rows: 2,
  seen: "/8A=",
});

/**
 * A campaign at revision 1, with two scenes, three creatures on both and everything that can refer
 * to them. The scene shown is `s1`, and the turn is of `k2`.
 */
export function createFullCampaign(database: Database, ref: CampaignRef): void {
  const { campaignId } = ref;
  createCampaign(database, campaign(ref), session(campaignId));
  const scenes = ["s1", "s2"];
  const creatures = ["k1", "k2", "k3"];
  saveChanges(database, ref, 0, {
    campaign: {
      ...campaign(ref),
      tips: [
        { id: "t1", scope: "general", text: `General tip of ${campaignId}` },
        { id: "t2", scope: "campaign", text: "Winter is near." },
        { id: "t3", scope: "scene", sceneId: "s1", text: "It smells of smoke." },
        { id: "t4", scope: "scene", sceneId: "s2", text: "It is quiet." },
      ],
    },
    scenes: scenes.map((id) => ({
      ...scene(campaignId, id),
      effects: [effectOn("e1", "k1"), effectOn("e2", "k2")],
    })),
    creatures: creatures.map((id) => creature(campaignId, id)),
    monsterTemplates: [template(campaignId, "m1")],
    tokens: scenes.flatMap((s) => creatures.map((k) => token(`${s}-${k}`, s, k))),
    explorations: scenes.map(exploration),
    session: {
      ...session(campaignId),
      sceneId: "s1",
      initiative: creatures.map((creatureId) => ({ creatureId, result: 10 })),
      turn: { round: 3, creatureId: "k2" },
    },
  });
}

/** Two owners, each with a full campaign. All the ids inside the campaigns are the same. */
export function openWithTwoOwners(folder?: string) {
  const database = open(folder);
  const ada: CampaignRef = { ownerId: "ada", campaignId: "ada-campaign" };
  const bob: CampaignRef = { ownerId: "bob", campaignId: "bob-campaign" };
  for (const ref of [ada, bob]) {
    createUser(database, user(ref.ownerId));
    createFullCampaign(database, ref);
  }
  return { database, ada, bob };
}

/** Every row of every table, to prove that nothing changed. */
export function dump(database: Database): Record<string, unknown[]> {
  const tables = database
    .prepare<[], { name: string }>("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .all();
  return Object.fromEntries(
    tables.map(({ name }) => [name, database.prepare(`SELECT * FROM ${name}`).all()]),
  );
}
