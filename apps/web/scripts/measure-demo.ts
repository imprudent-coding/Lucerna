/**
 * Measures the demo page of the built preview in Chromium, with real pointer events.
 *
 *   PLAYWRIGHT_PATH=/path/to/node_modules/playwright pnpm --filter @lucerna/web measure:demo
 *
 * Playwright and its browser are large and only this script needs them, so they are not a
 * dependency of the repository. Without `PLAYWRIGHT_PATH`, the script looks for a global
 * installation: `npm install --global playwright && playwright install chromium`.
 *
 * It drags one token across the whole map for 20 seconds, in party view at night, with all 5
 * characters having darkvision. Then it opens and closes a door, which computes everything again.
 *
 * `HEADED=1` opens a window, which usually is needed to use the graphics card.
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { cpus, totalmem } from "node:os";
import path from "node:path";
import { distance } from "@lucerna/engine";
import { preview } from "vite";
import { createWorld } from "../src/demo/world.ts";
import { summarize } from "../src/demo/timings.ts";

const SEED = 1;
const DRAG_MS = 20_000;
const DOOR_TOGGLES = 60;
const WINDOW = { width: 1920, height: 1080 };
/** Where the token goes, as fractions of the map: back and forth over it, from top to bottom. */
const ROWS = [0.1, 0.3, 0.5, 0.7, 0.9];
const PATH = ROWS.flatMap((y, i) => (i % 2 === 0 ? [0.03, 0.97] : [0.97, 0.03]).map((x) => [x, y]));

// The few parts of Playwright used here, as its types are not installed.
interface Page {
  goto(url: string): Promise<unknown>;
  evaluate<T>(script: string): Promise<T>;
  mouse: {
    move(x: number, y: number): Promise<void>;
    down(): Promise<void>;
    up(): Promise<void>;
  };
  getByLabel(text: string | RegExp): { check(): Promise<void> };
  getByRole(role: string, options: { name: string }): { click(): Promise<void> };
  waitForSelector(selector: string, options?: { state: "detached" }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
}
interface Browser {
  version(): string;
  newPage(options: { viewport: object; locale: string }): Promise<Page>;
  close(): Promise<void>;
}
interface Playwright {
  chromium: { launch(options: { headless: boolean }): Promise<Browser> };
}

interface Measure {
  name: string;
  change: "move" | "door";
  duration: number;
}

function loadPlaywright(): Playwright {
  const require = createRequire(import.meta.url);
  const given = process.env.PLAYWRIGHT_PATH;
  if (given) return require(path.resolve(given)) as Playwright;
  try {
    return require("playwright") as Playwright;
  } catch {
    const folder = execFileSync("npm", ["root", "--global"], { encoding: "utf8" }).trim();
    return require(path.join(folder, "playwright")) as Playwright;
  }
}

/** A position along the path, from 0 to 1, at constant speed. */
function pointOnPath(along: number): [x: number, y: number] {
  const lengths = PATH.slice(1).map((to, i) => {
    const from = PATH[i] ?? to;
    return Math.hypot((to[0] ?? 0) - (from[0] ?? 0), (to[1] ?? 0) - (from[1] ?? 0));
  });
  let left = along * lengths.reduce((sum, length) => sum + length, 0);
  for (const [i, length] of lengths.entries()) {
    const [fromX = 0, fromY = 0] = PATH[i] ?? [];
    const [toX = 0, toY = 0] = PATH[i + 1] ?? [];
    if (left <= length) {
      const t = left / length;
      return [fromX + t * (toX - fromX), fromY + t * (toY - fromY)];
    }
    left -= length;
  }
  const [x = 0, y = 0] = PATH.at(-1) ?? [];
  return [x, y];
}

function report(title: string, times: readonly number[]): void {
  const summary = summarize(times);
  if (!summary) throw new Error(`No measure of: ${title}`);
  const { median, p95, max } = summary;
  const [a, b, c] = [median, p95, max].map((ms) => `${ms.toFixed(1)} ms`.padStart(9));
  console.log(`  ${title.padEnd(38)}${a}${b}${c}   (${times.length})`);
}

const world = createWorld(SEED);
const { image } = world.scene;
const start = world.views[0]?.creature.position;
if (!start) throw new Error("The map has no characters");

const server = await preview({
  configFile: path.resolve(import.meta.dirname, "../vite.preview.config.ts"),
  preview: { port: 0, host: "127.0.0.1" },
});
const address = server.httpServer.address();
if (address === null || typeof address === "string") throw new Error("The server has no port");
const browser = await loadPlaywright().chromium.launch({ headless: !process.env.HEADED });
try {
  const page = await browser.newPage({ viewport: WINDOW, locale: "en" });
  await page.goto(`http://127.0.0.1:${address.port}${server.config.base}demo/?seed=${SEED}`);
  await page.waitForSelector(".demo-canvas canvas");
  await page.waitForSelector(".demo-canvas p", { state: "detached" });
  for (let i = 1; i <= world.views.length; i++) {
    await page.getByRole("button", { name: `Character ${i}` }).click();
    await page.getByLabel(/^Darkvision/).check();
  }

  await page.evaluate(`
    window.measures = [];
    new PerformanceObserver((list) => {
      for (const { name, detail, duration } of list.getEntries()) {
        if (name.startsWith("lucerna:")) window.measures.push({ name, change: detail, duration });
      }
    }).observe({ type: "measure" });
  `);
  const box = await page.evaluate<{ x: number; y: number; width: number; height: number }>(
    `document.querySelector("canvas").getBoundingClientRect().toJSON()`,
  );
  if (Math.abs(box.width / box.height - image.width / image.height) > 0.01) {
    throw new Error("The canvas is not the whole map");
  }
  const move = (x: number, y: number) =>
    page.mouse.move(box.x + x * box.width, box.y + y * box.height);
  const takeMeasures = async () => {
    await page.waitForTimeout(500);
    return page.evaluate<Measure[]>(`window.measures.splice(0)`);
  };

  // The browser itself draws on the processor here, so this tells how much of the time is that.
  const idle = await page.evaluate<number[]>(`new Promise((resolve) => {
    const times = [];
    requestAnimationFrame(function next(time) {
      times.push(time);
      if (times.length > 120) resolve(times.slice(1).map((end, i) => end - times[i]));
      else requestAnimationFrame(next);
    });
  })`);

  await move(start[0] / image.width, start[1] / image.height);
  await page.mouse.down();
  let events = 0;
  const begin = performance.now();
  for (let passed = 0; passed < DRAG_MS; passed = performance.now() - begin) {
    await move(...pointOnPath(passed / DRAG_MS));
    events++;
  }
  await page.mouse.up();
  const drag = await takeMeasures();

  // The dragged token is at the end of the path, far from every door. The others must not cover it.
  const doorPlaces = world.scene.openings
    .filter(({ type }) => type === "door")
    .map(({ from, to }) => [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2] as const);
  const door = doorPlaces.find((place) =>
    world.views.every(({ creature }) => distance(creature.position, place) > world.scene.grid.size),
  );
  if (!door) throw new Error("The map has no door that can be clicked");
  await move(door[0] / image.width, door[1] / image.height);
  for (let i = 0; i < DOOR_TOGGLES; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(50);
  }
  const doors = await takeMeasures();

  // How long the graphics take to finish, which the page cannot see: reading a pixel waits for it.
  const finished = await page.evaluate<number[]>(`(async () => {
    const canvas = document.querySelector("canvas");
    const gl = canvas.getContext("webgl2");
    const button = document.querySelector(".demo-controls fieldset button");
    const pixel = new Uint8Array(4);
    const times = [];
    for (let i = 0; i < 60; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      const start = performance.now();
      const key = i % 2 === 0 ? "ArrowUp" : "ArrowDown";
      button.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await Promise.resolve();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      times.push(performance.now() - start);
    }
    return times;
  })()`);
  const graphics = await page.evaluate<string>(`(() => {
    const gl = document.querySelector("canvas").getContext("webgl2");
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  })()`);

  const times = (measures: Measure[], kind: string, change: string) =>
    measures
      .filter(({ name, change: of }) => name === `lucerna:${kind}` && of === change)
      .map(({ duration }) => duration);
  const processors = cpus();
  console.log(`Processor: ${processors[0]?.model}, ${processors.length} cores`);
  console.log(`Memory: ${Math.round(totalmem() / 2 ** 30)} GiB, system: ${process.platform}`);
  console.log(`Browser: Chromium ${browser.version()}${process.env.HEADED ? "" : ", headless"}`);
  console.log(`Graphics: ${graphics}`);
  if (/swiftshader|llvmpipe|software/i.test(graphics)) {
    console.log("There is no graphics card: the processor does the drawing too.");
  }
  console.log(`Map ${SEED}: 500 wall segments, 10 lights, 5 characters`);
  console.log(`Canvas: ${Math.round(box.width)} × ${Math.round(box.height)} pixels`);
  console.log(`\n${"".padEnd(40)}   median      p95      max   (samples)`);
  console.log(`One token dragged for ${DRAG_MS / 1000} s, with ${events} pointer events`);
  const updates = times(drag, "engine", "move");
  console.log(`  ${(updates.length / (DRAG_MS / 1000)).toFixed(0)} updates per second`);
  report("engine", updates);
  report("engine and passing the drawing", times(drag, "update", "move"));
  report("between two frames, updated or not", times(drag, "frame", "move"));
  console.log("One door opened or closed: everything computed again");
  report("engine", times(doors, "engine", "door"));
  report("engine and passing the drawing", times(doors, "update", "door"));
  console.log("For comparison");
  report("between two frames, page at rest", idle);
  report("one move with the arrows, until drawn", finished);
} finally {
  await browser.close();
  await server.close();
}
