// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MapLight, MapModel, MapToken, MapView } from "../src/rendering/map-view.ts";
import { PixiMapView } from "../src/rendering/pixi-map-view.ts";

// PixiJS without a graphics card: what it would draw and keep in the graphics memory.

/** The texture of the light, when it was drawn. */
interface Target {
  width: number;
  height: number;
}

const makeLight = (): MapLight => {
  const polygon = [[0, 0], [90, 0], [90, 90]] as const; // prettier-ignore
  const area = { center: [60, 30] as const, polygon };
  return {
    outdoors: "darkness",
    indoor: [polygon],
    lights: [{ color: "#ffb066", bright: area, lit: area }],
  };
};

interface Drawn {
  children: Drawn[];
  position: { x: number; y: number };
  scale: { x: number };
  visible: boolean;
}

const graphics = vi.hoisted((): { textures: Set<object>; world: unknown; lights: Target[] } => ({
  textures: new Set(),
  lights: [],
  world: null,
}));
vi.mock("pixi.js", async (importActual) => {
  const actual = await importActual<object>();
  class WebGLRenderer {
    canvas = document.createElement("canvas");
    resolution = 1;
    texture = {
      initSource(source: { once(event: "destroy", run: () => void): void }) {
        graphics.textures.add(source);
        source.once("destroy", () => graphics.textures.delete(source));
      },
    };
    init = () => Promise.resolve();
    resize(width: number, height: number) {
      Object.assign(this.canvas, { width, height });
    }
    render({ container, target }: { container: unknown; target?: Target }) {
      if (target) graphics.lights.push({ width: target.width, height: target.height });
      else graphics.world = container;
    }
    destroy() {
      this.canvas.remove();
    }
  }
  return { ...actual, WebGLRenderer };
});

const bitmaps = new Set<object>();
/** What the server answers for each address, in order of request. */
let requests: { url: string; answer: (status?: number) => void }[] = [];
let now = 0;
let frames: FrameRequestCallback[] = [];
let hasMotion = true;
let fades: { onfinish?: () => void }[] = [];

const bitmap = (width = 64, height = 64) => {
  const made = { width, height, close: () => void bitmaps.delete(made) };
  bitmaps.add(made);
  return made;
};

beforeEach(() => {
  graphics.textures.clear();
  graphics.lights = [];
  bitmaps.clear();
  requests = [];
  frames = [];
  fades = [];
  now = 1000;
  hasMotion = true;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("matchMedia", () => ({ matches: !hasMotion, addEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} }); // prettier-ignore
  vi.stubGlobal("createImageBitmap", () => Promise.resolve(bitmap()));
  const context = new Proxy({}, { get: () => () => ({ precision: 23 }), set: () => true });
  vi.stubGlobal("OffscreenCanvas", class { getContext = () => context; transferToImageBitmap = () => bitmap(); }); // prettier-ignore
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as never);
  Element.prototype.animate = () => {
    const fade = {};
    fades.push(fade);
    return fade as Animation;
  };
  vi.stubGlobal("fetch", (url: string, { signal }: RequestInit) => {
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    signal?.addEventListener("abort", () => reject(signal.reason as Error));
    const answer = (status = 200) =>
      resolve({ ok: status === 200, status, blob: () => Promise.resolve(new Blob()) });
    requests.push({ url, answer });
    return promise;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** What was promised arrives. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

async function answer(url: string, status?: number): Promise<void> {
  const index = requests.findIndex((request) => request.url === url);
  const [request] = requests.splice(index, index < 0 ? 0 : 1);
  if (!request) throw new Error(`Nobody asked for ${url}`);
  request.answer(status);
  await settle();
}

/** Runs the frames until `duration` is over. */
function pass(duration: number): void {
  const end = now + duration;
  while (now < end) {
    now = Math.min(now + 16, end);
    for (const run of frames.splice(0)) run(now);
  }
}

async function open(isInteractive = false) {
  const container = document.createElement("div");
  document.body.append(container);
  Object.defineProperties(container, {
    clientWidth: { value: 1000 },
    clientHeight: { value: 500 },
  });
  const onImageShown = vi.fn();
  const onImageError = vi.fn();
  const view = await PixiMapView.create(container, { isInteractive, onImageShown, onImageError });
  return { view, container, onImageShown, onImageError };
}

const token = (id: string, image: string | null, x = 50): MapToken => ({
  id,
  position: [x, 50],
  size: 1,
  image,
  name: id,
  color: "#ffffff",
  isDraggable: false,
  isSelected: false,
  isFocused: false,
  isHidden: false,
});
const map = (source: string, tokens: MapToken[] = [], rest: Partial<MapModel> = {}): MapModel => ({
  image: { source, width: 2000, height: 1000 },
  grid: { size: 100, offsetX: 0, offsetY: 0, isShown: true },
  tokens,
  framing: null,
  ...rest,
});

const world = () => graphics.world as Drawn;
/** The tokens are the fifth layer, in the order of `PixiMapView`. */
const shownTokens = () => (world().children[4]?.children ?? []).map(({ position: { x } }) => x);
const isWhole = (view: MapView) => view.camera.scale === 0.5;

test("nothing is drawn before the first map is complete", async () => {
  const { view, onImageShown } = await open();
  view.update(map("a", [token("hero", null)]));
  pass(100);
  expect(world().visible).toBe(false);
  await answer("a");
  expect(world().visible).toBe(true);
  expect(shownTokens()).toEqual([50]);
  expect(onImageShown).toHaveBeenCalledOnce();
  expect(fades).toHaveLength(0);
});

test("another map takes the place of the old one only when complete, with its own tokens", async () => {
  const { view, container, onImageError } = await open();
  view.update(map("a", [token("hero", null, 100)]));
  await answer("a");
  view.update(map("b", [token("boss", "boss.png", 700)]));
  pass(5000);
  expect(shownTokens()).toEqual([100]);
  // The image fails once, and the scene changes while it is loading.
  await answer("b", 503);
  expect(onImageError).toHaveBeenCalledOnce();
  view.update(map("b", [token("boss", "boss.png", 800)]));
  await answer("boss.png");
  view.retryImages();
  await settle();
  expect(shownTokens()).toEqual([100]);
  await answer("b");
  expect(shownTokens()).toEqual([800]);

  // The old one fades over it, and then goes.
  expect(container.querySelectorAll("canvas")).toHaveLength(2);
  expect(fades).toHaveLength(1);
  fades[0]?.onfinish?.();
  expect(container.querySelectorAll("canvas")).toHaveLength(1);
});

test("in a hidden page the map changes without a copy that would never go", async () => {
  const { view, container } = await open();
  view.update(map("a"));
  await answer("a");
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  for (const source of ["b", "c", "d"]) {
    view.update(map(source, [token("hero", null, 300)]));
    await answer(source);
    expect(shownTokens()).toEqual([300]);
  }
  expect(container.querySelectorAll("canvas")).toHaveLength(1);
  hidden.mockReturnValue(false);
  view.update(map("a"));
  await answer("a");
  expect(container.querySelectorAll("canvas")).toHaveLength(2);
});

test("going back while the other map loads keeps the first one and forgets the other", async () => {
  const { view, onImageShown } = await open();
  view.update(map("a", [token("hero", null, 100)]));
  await answer("a");
  const before = graphics.textures.size;
  view.update(map("b", [token("boss", "boss.png")]));
  await answer("boss.png");
  view.update(map("a", [token("hero", null, 300)]));
  pass(500);
  expect(shownTokens()).toEqual([300]);
  await answer("b");
  expect(shownTokens()).toEqual([300]);
  expect(onImageShown).toHaveBeenCalledOnce();
  expect(graphics.textures.size).toBe(before);
});

test("the framing moves smoothly on the same map, and at once on another one", async () => {
  const { view } = await open();
  view.update(map("a"));
  await answer("a");
  expect(isWhole(view)).toBe(true);
  const framing = { x: 0, y: 0, width: 500, height: 250 };
  view.update(map("a", [], { framing }));
  pass(300);
  expect(view.camera.scale).toBeGreaterThan(0.5);
  expect(view.camera.scale).toBeLessThan(2);
  // Another update does not start it again.
  view.update(map("a", [token("hero", null)], { framing: { ...framing } }));
  pass(700);
  expect(view.camera).toEqual({ center: [250, 125], scale: 2 });
  view.update(map("a"));
  pass(1000);
  expect(isWhole(view)).toBe(true);

  view.update(map("b", [], { framing }));
  await answer("b");
  expect(view.camera.scale).toBe(2);
});

test("with reduced motion everything changes at once", async () => {
  hasMotion = false;
  const { view } = await open();
  view.update(map("a", [token("hero", null, 100)]));
  await answer("a");
  const framing = { x: 0, y: 0, width: 500, height: 250 };
  view.update(map("a", [token("hero", null, 400)], { framing }));
  pass(16);
  expect(view.camera.scale).toBe(2);
  expect(shownTokens()).toEqual([400]);
  view.update(map("b"));
  await answer("b");
  expect(fades).toHaveLength(0);
});

test("the image of an appearance stays until the new one arrives", async () => {
  const { view } = await open();
  view.update(map("a", [token("hero", "wolf.png")]));
  await answer("wolf.png");
  await answer("a");
  const sprites = () => world().children[4]?.children[0]?.children[0]?.children[1]?.children.length;
  expect(sprites()).toBe(1);
  const before = graphics.textures.size;
  view.update(map("a", [token("hero", "bear.png")]));
  pass(1000);
  expect(sprites()).toBe(1);
  await answer("bear.png");
  // Both, while one fades into the other.
  expect(sprites()).toBe(2);
  pass(1000);
  expect(sprites()).toBe(1);
  expect(graphics.textures.size).toBe(before);
  expect(requests).toEqual([]);
});

test("a lost graphics memory loads the wanted map again", async () => {
  const { view } = await open();
  view.update(map("a"));
  await answer("a");
  view.update(map("b", [token("boss", null, 700)]));
  view.canvas.dispatchEvent(new Event("webglcontextlost"));
  view.canvas.dispatchEvent(new Event("webglcontextrestored"));
  // The server would refuse the first one now.
  expect(requests.map(({ url }) => url)).toEqual(["b", "b"]);
  requests.shift();
  await answer("b");
  expect(shownTokens()).toEqual([700]);
});

test("the GM's map still changes at once", async () => {
  const { view } = await open(true);
  const model = (source: string, x: number): MapModel => {
    const { image, grid, tokens } = map(source, [token("hero", null, x)]);
    return { image, grid, tokens };
  };
  view.update(model("a", 100));
  pass(16);
  expect(world().visible).toBe(true);
  await answer("a");
  view.update(model("b", 300));
  pass(16);
  expect(shownTokens()).toEqual([300]);
  expect(fades).toHaveLength(0);
});

test("the light is drawn again only when it or the view changes, and is freed when it is off", async () => {
  const { view } = await open(true);
  const model = { ...map("a", [token("hero", null)]), light: makeLight() };
  const drawn = () => graphics.lights.splice(0);
  view.update(model);
  await answer("a");
  pass(50);
  expect(drawn()).toEqual([{ width: 1000, height: 500 }]);

  view.update({ ...model, tokens: [token("hero", null, 300)] });
  pass(50);
  expect(drawn()).toEqual([]);
  view.zoomIn();
  pass(50);
  expect(drawn()).toHaveLength(1);
  view.update({ ...model, light: makeLight() });
  pass(50);
  expect(drawn()).toHaveLength(1);

  view.update({ ...model, light: null });
  expect(drawn()).toEqual([{ width: 1, height: 1 }]);
  view.zoomOut();
  pass(50);
  expect(drawn()).toEqual([]);

  view.update(model);
  pass(50);
  expect(drawn()).toHaveLength(1);
  view.canvas.dispatchEvent(new Event("webglcontextlost"));
  view.canvas.dispatchEvent(new Event("webglcontextrestored"));
  pass(50);
  expect(drawn()).toHaveLength(1);
  view.dispose();
});

test("2000 updates leave nothing behind", async () => {
  const { view } = await open();
  const answerAll = async () => {
    for (const request of requests.splice(0)) request.answer();
    await settle();
  };
  const step = (i: number) =>
    map(
      `map-${Math.floor(i / 40) % 3}`,
      Array.from({ length: 5 + (i % 4) }, (_, n) => token(`t${n}`, `look-${(i + n) % 7}`, i)),
      { framing: i % 9 === 0 ? { x: i, y: 0, width: 300, height: 300 } : null },
    );
  const counts: number[] = [];
  for (let i = 0; i < 2000; i++) {
    view.update(step(i));
    // Some images arrive when the scene has already changed.
    if (i % 3 === 0) await answerAll();
    pass(i % 5 === 0 ? 400 : 16);
    for (const fade of fades.splice(0)) fade.onfinish?.();
    // The same scene with everything at rest, at the start and at the end.
    if (i % 120 === 39) {
      view.update(step(39));
      await answerAll();
      await answerAll();
      pass(1000);
      counts.push(graphics.textures.size);
      expect(bitmaps.size).toBe(0);
    }
  }
  expect(counts.length).toBeGreaterThan(10);
  expect(new Set(counts).size).toBe(1);
  expect(document.querySelectorAll("canvas")).toHaveLength(1);
  view.dispose();
  await settle();
  expect(graphics.textures.size).toBe(0);
  expect(document.querySelectorAll("canvas")).toHaveLength(0);
}, 30_000);
