import { cpus } from "node:os";
import {
  distance,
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

/** The same map by day, with 30 windows a square wide in the outer walls of the building. */
function withWindows(): typeof scene {
  const corners = scene.zones[0]?.polygon ?? [];
  const taken = scene.openings.map(({ from, to }): Point => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]); // prettier-ignore
  const windows = scene.openings.filter(({ type }) => type === "window");
  for (const [i, [ax, ay]] of corners.entries()) {
    const [bx, by] = corners[(i + 1) % corners.length] ?? [ax, ay];
    const length = distance([ax, ay], [bx, by]);
    const at = (along: number): [number, number] => [ax + ((bx - ax) * along) / length, ay + ((by - ay) * along) / length]; // prettier-ignore
    for (let along = gridSize / 2; along + 1.5 * gridSize <= length; along += 1.5 * gridSize) {
      const middle = at(along + gridSize / 2);
      if (windows.length >= 30 || taken.some((other) => distance(other, middle) < gridSize))
        continue;
      windows.push({ id: `extra-${i}-${along}`, type: "window", from: at(along), to: at(along + gridSize) }); // prettier-ignore
    }
  }
  if (windows.length !== 30) throw new Error("There is no room for 30 windows");
  return { ...scene, openings: [...scene.openings.filter(({ type }) => type !== "window"), ...windows] }; // prettier-ignore
}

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

const windowed = withWindows();
measure("(c) everything by day, with 30 windows", () => {
  const around = prepareObstacles(windowed);
  const { lights } = lightScene(around, { ...windowed, ambientLight: "day" });
  return [lights, creatures.map((creature) => lookFrom(around, creature, gridSize))];
});
