import { mkdtempSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import path from "node:path";
import { generateMap } from "@lucerna/engine/mapgen";
import {
  parseCommand,
  rescaleScene,
  type CommandType,
  type Creature,
  type Point,
  type Scene,
  type Session,
  type Token,
} from "@lucerna/schema";
import { openDatabase } from "../src/database.ts";
import { createCampaign, createUser, saveChanges } from "../src/storage/index.ts";
import { Tables } from "../src/tables.ts";

// A move from the command to the message for the players, saving included, on a map of 8000 x 6000 pixels with
// 500 wall segments, 10 lights, 5 characters and 20 monsters. Then the largest strokes of the fog.
const SIZE = { width: 8000, height: 6000 };
const MOVES = 500;

const ref = { ownerId: "u1", campaignId: "c1" };
const map = generateMap({ seed: 1, columns: 40, rows: 30 });
const count = map.scene.walls.reduce((sum, { points }) => sum + points.length - 1, 0);
if (count !== 500 || map.scene.lights.length !== 10) throw new Error("It is another map");
const scaled = rescaleScene({ ...map.scene }, SIZE);
if (!scaled.ok) throw new Error(JSON.stringify(scaled.errors));
const { grid, walls, openings, lights, zones } = scaled.scene;
const scene: Scene = {
  ...{ id: "s1", campaignId: ref.campaignId, name: "Large", gmNotes: "", ambientLight: "night" },
  ...{ grid, walls, openings, lights, zones, effects: [] },
  image: { fileId: "map", ...SIZE },
};
const scale = SIZE.width / map.scene.image.width;
const places = map.characters.map(([x, y]): Point => [x * scale, y * scale]);

const creature = (id: string, kind: Creature["kind"]): Creature => ({
  ...{ id, kind, campaignId: ref.campaignId, name: id, gmNotes: "", armorClass: 15, speed: 6 },
  ...{ size: 1, darkvision: 12, initiativeBonus: 0, quickCards: [], markers: [] },
  appearances: [{ id: "a1", name: "Usual" }],
  defaultAppearanceId: "a1",
  activeAppearanceId: "a1",
  hitPoints: { current: 20, max: 20, temporary: 0 },
});
const creatures = [
  ...places.map((_, index) => creature(`character-${index}`, "character")),
  ...Array.from({ length: 20 }, (_, index) => creature(`monster-${index}`, "monster")),
];
const tokens = creatures.map(({ id, kind }, index): Token => ({
  ...{ id: `t-${id}`, sceneId: scene.id, creatureId: id, size: 1, hidden: false, controlledBy: [] },
  position:
    kind === "character"
      ? (places[index] ?? [0, 0])
      : [((index * 1237) % 79) * 100 + 50, ((index * 733) % 59) * 100 + 50],
}));
const session: Session = {
  ...{ id: "ss1", campaignId: ref.campaignId, visionMode: "party", initiative: [] },
  ...{ knownCreatureIds: [], curtain: { lowered: false }, playersScreenLanguage: "en" },
};

/** Walks through the places of all the characters, so the path crosses rooms, yard and cave. */
function pathPoint(step: number): Point {
  const along = (step / MOVES) * (places.length - 1);
  const [from, to] = [places[Math.floor(along)], places[Math.ceil(along)]];
  if (!from || !to) throw new Error("The path is too short");
  const t = along % 1;
  return [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])];
}

function report(name: string, times: number[]): void {
  times.sort((a, b) => a - b);
  const at = (part: number) => (times[Math.floor(part * (times.length - 1))] ?? NaN).toFixed(1);
  console.log(`${name}: median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${at(1)} ms`);
}

const folder = mkdtempSync(path.join(tmpdir(), "lucerna-bench-"));
const database = openDatabase(folder);
try {
  const user = { id: ref.ownerId, name: "GM", role: "gm", disabled: false, passwordHash: "-" };
  createUser(database, { ...user, role: "gm" });
  const campaign = { id: ref.campaignId, ownerId: ref.ownerId, name: "C", gmNotes: "", tips: [] };
  createCampaign(database, { ...campaign, distanceUnit: "metres", showWounded: false }, session);
  const shown = { ...session, sceneId: scene.id };
  saveChanges(database, ref, 0, { scenes: [scene], creatures, tokens, session: shown });

  const tables = new Tables(database);
  const sizes = { gm: [] as number[], players: [] as number[] };
  const screen = (list: number[]) => ({
    send: (text: string) => void list.push(text.length),
    close: () => {},
  });
  const gm = tables.openForGm(ref, screen(sizes.gm));
  tables.openForPlayers(ref, screen(sizes.players));
  const run = (type: CommandType, fields: object): number => {
    const parsed = parseCommand({ type, requestId: "r", ...fields });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.error));
    const start = performance.now();
    const outcome = gm.run(parsed.command);
    const time = performance.now() - start;
    if (outcome === "busy" || !outcome.ok) throw new Error(JSON.stringify(outcome));
    return time;
  };
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const move = (step: number) => run("move_token", { tokenId: "t-character-0", position: pathPoint(step) }); // prettier-ignore
  const steps = Array.from({ length: MOVES }, (_, step) => step);

  console.log(`Node ${process.version}, ${cpus()[0]?.model}`);
  report("First move", [move(0)]);
  report("A character moves, exploring", steps.map(move));
  console.log(`Last messages: players ${sizes.players.at(-1)}, GM ${sizes.gm.at(-1)} characters`);
  run("clear_exploration", { sceneId: scene.id });
  const paced: number[] = [];
  for (const step of steps.slice(0, 100)) {
    paced.push(move(step * 5));
    await sleep(50);
  }
  report("The same, one every 50 ms", paced);
  const monster = (step: number) => run("move_token", { tokenId: "t-monster-3", position: pathPoint(step) }); // prettier-ignore
  report("A monster moves", steps.map(monster));
  const door = scene.openings.find(({ type }) => type === "door");
  const open = (step: number) => run("set_door_state", { sceneId: scene.id, openingId: door?.id, state: step % 2 === 0 ? "open" : "closed" }); // prettier-ignore
  report("A door opens or closes", steps.slice(0, 50).map(open));

  const zigzag = (radius: number) =>
    steps.slice(0, 20).map((step) => {
      const points = Array.from({ length: 2000 }, (_, index) => [
        (index * 7919) % SIZE.width,
        index % 2 === 0 ? 0 : SIZE.height - step,
      ]);
      const shape = { type: "brush", points, radius };
      return run("paint_fog", { sceneId: scene.id, action: step % 2 === 0 ? "cover" : "reveal", shape }); // prettier-ignore
    });
  report("A stroke of 2,000 points, radius 1", zigzag(1));
  report("A stroke of 2,000 points, radius 65,536", zigzag(65_536));
  console.log(`Last messages: players ${sizes.players.at(-1)}, GM ${sizes.gm.at(-1)} characters`);
} finally {
  database.close();
  rmSync(folder, { recursive: true });
}
