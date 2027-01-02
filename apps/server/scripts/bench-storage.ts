import { mkdtempSync, rmSync, statSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { generateMap } from "@lucerna/engine/mapgen";
import type { Creature, Scene, Token } from "@lucerna/schema";
import { DATABASE_FILE, openDatabase } from "../src/database.ts";
import {
  createCampaign,
  createUser,
  listEntities,
  loadGameState,
  saveChanges,
} from "../src/storage/index.ts";

// A large campaign: 20 scenes of 500 wall segments, and 300 creatures with a token each.
const SCENES = 20;
const CREATURES = 300;
const LOADS = 30;
const MOVES = 500;

const ref = { ownerId: "u1", campaignId: "c1" };
const scenes = Array.from({ length: SCENES }, (_, index): Scene => {
  const map = generateMap({ seed: index + 1, wallSegments: 500 }).scene;
  return {
    id: `scene-${index}`,
    campaignId: ref.campaignId,
    name: `Scene ${index}`,
    gmNotes: "",
    image: { fileId: `map-${index}`, width: map.image.width, height: map.image.height },
    grid: map.grid,
    ambientLight: "night",
    walls: map.walls,
    openings: map.openings,
    lights: map.lights,
    zones: map.zones,
    effects: [],
  };
});
const creatures = Array.from({ length: CREATURES }, (_, index): Creature => ({
  id: `creature-${index}`,
  campaignId: ref.campaignId,
  kind: "monster",
  name: `Creature ${index}`,
  gmNotes: "Something that only the GM knows.",
  armorClass: 15,
  speed: 6,
  size: 1,
  darkvision: 12,
  initiativeBonus: 2,
  quickCards: Array.from({ length: 5 }, (_, card) => ({
    id: `card-${card}`,
    name: `Ability ${card}`,
    text: "What it does, in a few words that the GM wrote. ".repeat(3),
  })),
  appearances: [{ id: "a1", name: "Usual", imageId: `portrait-${index}` }],
  defaultAppearanceId: "a1",
  activeAppearanceId: "a1",
  hitPoints: { current: 20, max: 20, temporary: 0 },
  markers: [{ type: "condition", condition: "prone", visibility: "everyone" }],
}));
const tokens = creatures.map(({ id }, index): Token => ({
  id: `token-${index}`,
  sceneId: `scene-${index % SCENES}`,
  creatureId: id,
  position: [100 + index, 100],
  size: 1,
  hidden: false,
  controlledBy: [],
}));

const folder = mkdtempSync(path.join(tmpdir(), "lucerna-bench-"));
const database = openDatabase(folder);
try {
  createUser(database, { id: "u1", name: "GM", role: "gm", disabled: false, passwordHash: "x" });
  createCampaign(
    database,
    {
      id: ref.campaignId,
      ownerId: ref.ownerId,
      name: "Large",
      gmNotes: "",
      distanceUnit: "feet",
      tips: [],
      showWounded: false,
    },
    {
      id: "session",
      campaignId: ref.campaignId,
      visionMode: "party",
      initiative: [],
      knownCreatureIds: [],
      curtain: { lowered: false },
      playersScreenLanguage: "en",
    },
  );
  const { state } = loadGameState(database, ref);
  const session = { ...state.session, sceneId: "scene-0" };
  let { revision } = saveChanges(database, ref, 0, { scenes, creatures, tokens, session });
  database.pragma("wal_checkpoint(TRUNCATE)");

  console.log(`${process.version}, ${cpus()[0]?.model}`);
  console.log(`Database: ${kib(DATABASE_FILE)} KiB`);
  measure("Load the running table", LOADS, () => loadGameState(database, ref));
  measure("List the 20 scenes", LOADS, () => listEntities(database, ref, "scenes"));
  database.pragma("wal_checkpoint(TRUNCATE)");
  measure("Move a token", MOVES, (run) => {
    const token = {
      ...(tokens[run % CREATURES] as Token),
      position: [run, 200] as [number, number],
    };
    ({ revision } = saveChanges(database, ref, revision, { tokens: [token] }));
    if (run === 0) console.log(`Written for the first move: ${kib(`${DATABASE_FILE}-wal`)} KiB`);
  });
} finally {
  database.close();
  rmSync(folder, { recursive: true });
}

function kib(file: string): number {
  return Math.round(statSync(path.join(folder, file)).size / 1024);
}

function measure(name: string, runs: number, work: (run: number) => unknown): void {
  const times = Array.from({ length: runs }, (_, run) => {
    const start = performance.now();
    work(run);
    return performance.now() - start;
  }).sort((a, b) => a - b);
  const at = (part: number) => (times[Math.floor((runs - 1) * part)] as number).toFixed(2);
  console.log(`${name}: median ${at(0.5)} ms, 95% ${at(0.95)} ms, worst ${at(1)} ms`);
}
