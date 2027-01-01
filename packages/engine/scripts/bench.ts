import { cpus } from "node:os";
import {
  lightScene,
  lookFrom,
  prepareObstacles,
  viewPoint,
  type Creature,
  type Point,
} from "@lucerna/engine";
import { generateMap } from "@lucerna/engine/mapgen";

const RUNS = 1000;
const WARM_UP = 200;

const { scene, characters } = generateMap({ seed: 1 });
const wallSegments = scene.walls.reduce((sum, { points }) => sum + points.length - 1, 0);
if (wallSegments !== 500 || scene.lights.length !== 10 || characters.length !== 5) {
  throw new Error("The benchmark needs 500 wall segments, 10 lights and 5 characters");
}
const creatures = characters.map((position, i): Creature => ({
  id: `c${i + 1}`,
  position,
  darkvision: 12,
  contributes: true,
}));
const gridSize = scene.grid.size;

function computeAll() {
  const obstacles = prepareObstacles(scene);
  const lighting = lightScene(obstacles, { ...scene, ambientLight: "night" });
  const views = creatures.map((creature) => lookFrom(obstacles, creature, gridSize));
  return { obstacles, lighting, views };
}

/** Walks through the places of all the characters, so the path crosses rooms, yard and cave. */
function pathPoint(run: number): Point {
  const along = ((run % 500) / 500) * (characters.length - 1);
  const from = characters[Math.floor(along)];
  const to = characters[Math.floor(along) + 1];
  if (from === undefined || to === undefined) throw new Error("The path is too short");
  const t = along % 1;
  return [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])];
}

function measure(name: string, update: (run: number) => unknown): void {
  const times: number[] = [];
  for (let run = 0; run < WARM_UP + RUNS; run++) {
    const start = performance.now();
    update(run);
    if (run >= WARM_UP) times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const at = (fraction: number) => (times[Math.floor(fraction * (RUNS - 1))] ?? NaN).toFixed(2);
  console.log(`${name}: median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${at(1)} ms`);
}

console.log(`Node ${process.version}, ${cpus()[0]?.model}, ${RUNS} runs after ${WARM_UP}`);
const start = performance.now();
const { obstacles, lighting, views } = computeAll();
console.log(`First computation, before any warm-up: ${(performance.now() - start).toFixed(2)} ms`);

measure("(a) everything", computeAll);
measure("(b) one token dragged", (run) => {
  const [creature, ...others] = creatures;
  if (creature === undefined) throw new Error("No creature");
  const moved = { ...creature, position: pathPoint(run) };
  const party = [lookFrom(obstacles, moved, gridSize), ...views.slice(1)];
  return [moved, ...others].map(({ position }) => viewPoint(party, lighting, position));
});
