// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MapFog, MapLight, MapModel, MapToken, MapView } from "../src/rendering/map-view.ts";
import type { TokenMarks } from "../src/markers/seriousness.ts";
import { PixiMapView } from "../src/rendering/pixi-map-view.ts";
import { placeIcons } from "../src/rendering/token-icons.ts";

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
  alpha: number;
}

/** A tile of the image, or the grid: what its shader reads. */
interface Shaded {
  shader: { resources: { shading: { uniforms: { uHasFog: number } } } };
}

/** What was drawn in the textures before each frame, and what the frame then had. */
interface Frame {
  readonly textures: number;
  readonly hasFog: readonly number[];
}

interface Graphics {
  textures: Set<object>;
  world: unknown;
  lights: Target[];
  frames: Frame[];
}
const graphics = vi.hoisted((): Graphics => ({
  textures: new Set(),
  lights: [],
  world: null,
  frames: [],
}));
/** Of the tiles and the grid that are visible. */
function fogOf(world: Drawn): number[] {
  if (!world.visible) return [];
  const shaded = [...(world.children[0]?.children ?? []), world.children[1]];
  return shaded.map((mesh) => (mesh as unknown as Shaded).shader.resources.shading.uniforms.uHasFog); // prettier-ignore
}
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
      else {
        graphics.world = container;
        graphics.frames.push({ textures: graphics.lights.length, hasFog: fogOf(container as Drawn) }); // prettier-ignore
      }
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
let fades: object[] = [];

const bitmap = (width = 64, height = 64) => {
  const made = { width, height, close: () => void bitmaps.delete(made) };
  bitmaps.add(made);
  return made;
};

beforeEach(() => {
  graphics.textures.clear();
  graphics.lights = [];
  graphics.frames = [];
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
  const onImageLoading = vi.fn();
  const options = { isInteractive, onImageShown, onImageError, onImageLoading };
  const view = await PixiMapView.create(container, options);
  return { view, container, onImageShown, onImageError, onImageLoading };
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
  expect(fades).toHaveLength(1);
});

test("the old map goes at once, and the other one appears only when complete, with its own tokens", async () => {
  const { view, container, onImageError, onImageLoading } = await open();
  view.update(map("a", [token("hero", null, 100)]));
  await answer("a");
  onImageLoading.mockClear();
  const expectNothing = () => {
    expect(view.canvas.style.visibility).toBe("hidden");
    expect(shownTokens()).toEqual([]);
  };
  view.update(map("b", [token("boss", "boss.png", 700)]));
  // Without waiting for a frame.
  expectNothing();
  expect(onImageLoading).toHaveBeenCalledOnce();
  pass(5000);
  // The image fails once, and the scene changes while it is loading.
  await answer("b", 503);
  expect(onImageError).toHaveBeenCalledOnce();
  view.update(map("b", [token("boss", "boss.png", 800)]));
  await answer("boss.png");
  view.retryImages();
  await settle();
  pass(50);
  expectNothing();
  await answer("b");
  expect(view.canvas.style.visibility).toBe("visible");
  expect(shownTokens()).toEqual([800]);
  expect(onImageLoading).toHaveBeenCalledOnce();
  expect(container.querySelectorAll("canvas")).toHaveLength(1);
});

test("in a hidden page the map appears without a fade", async () => {
  const { view } = await open();
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  view.update(map("a", [token("hero", null, 300)]));
  await answer("a");
  expect(shownTokens()).toEqual([300]);
  expect(fades).toHaveLength(0);
});

test("going back while the other map loads shows the first one again and forgets the other", async () => {
  const { view } = await open();
  view.update(map("a", [token("hero", null, 100)]));
  await answer("a");
  const before = graphics.textures.size;
  view.update(map("b", [token("boss", "boss.png")]));
  await answer("boss.png");
  view.update(map("a", [token("hero", null, 300)]));
  await answer("b");
  expect(view.canvas.style.visibility).toBe("hidden");
  await answer("a");
  // At its place, without sliding there from the old one.
  expect(shownTokens()).toEqual([300]);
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

const makeFog = (basis: object = {}): MapFog => {
  const area = { center: [60, 30] as const, polygon: [[0, 0], [90, 0], [90, 90]] as const }; // prettier-ignore
  return { views: [{ sight: area, darkvision: area, isDimmed: false }], cells: null, basis };
};
/** The transparency of each token, in the order of arrival. */
const alphas = () => (world().children[4]?.children ?? []).map(({ alpha }) => alpha);

test("no frame has the map without its fog, whatever happens", async () => {
  const { view } = await open();
  const shown = () => graphics.frames.filter(({ hasFog }) => hasFog.length > 0);
  const expectCovered = () => {
    expect(shown().length).toBeGreaterThan(0);
    for (const { textures, hasFog } of shown()) {
      expect(new Set(hasFog)).toEqual(new Set([1]));
      // What is seen was drawn first.
      expect(textures).toBeGreaterThan(0);
    }
    graphics.frames = [];
  };
  view.update(map("a", [], { fog: makeFog() }));
  pass(50);
  expect(shown()).toEqual([]);
  await answer("a");
  pass(50);
  expectCovered();

  view.update(map("b", [], { fog: makeFog() }));
  await answer("b");
  pass(50);
  expectCovered();

  view.canvas.dispatchEvent(new Event("webglcontextlost"));
  view.canvas.dispatchEvent(new Event("webglcontextrestored"));
  graphics.lights = [];
  pass(50);
  expect(shown()).toEqual([]);
  await answer("b");
  pass(50);
  expectCovered();

  // Everything, and then the fog again: the first frame already has it.
  view.update(map("b", [], { fog: null }));
  pass(50);
  expect(shown().at(-1)?.hasFog).toEqual([0, 0]);
  graphics.frames = [];
  view.update(map("b", [], { fog: makeFog() }));
  pass(50);
  expectCovered();
  view.dispose();
});

test("the sight is drawn again only when it or the view changes", async () => {
  const { view } = await open();
  const model = map("a", [token("hero", null)], { fog: makeFog() });
  const drawn = () => graphics.lights.splice(0);
  view.update(model);
  await answer("a");
  pass(50);
  expect(drawn()).toEqual([{ width: 1000, height: 500 }]);
  view.update({ ...model, tokens: [token("hero", null, 300)] });
  pass(500);
  expect(drawn()).toEqual([]);
  view.update({ ...model, fog: makeFog() });
  pass(500);
  expect(drawn()).toHaveLength(1);
  view.dispose();
});

test("what a token sees from its new place is drawn when it arrives, with who is there", async () => {
  const { view } = await open();
  const basis = {};
  view.update(map("a", [token("hero", null, 100)], { fog: makeFog(basis) }));
  await answer("a");
  expect(alphas()).toEqual([1]);
  graphics.lights = [];
  const arrived = [token("hero", null, 500), token("rat", null, 600)];
  view.update(map("a", arrived, { fog: makeFog(basis) }));
  pass(190);
  expect(graphics.lights).toHaveLength(0);
  expect(alphas()).toEqual([1, 0]);
  pass(20);
  expect(graphics.lights).toHaveLength(1);
  pass(100);
  expect(alphas()[1]).toBeGreaterThan(0);
  expect(alphas()[1]).toBeLessThan(1);
  pass(300);
  expect(alphas()).toEqual([1, 1]);

  // Out of sight it fades where it was, unless the GM changed what can be seen.
  view.update(map("a", arrived.slice(0, 1), { fog: makeFog(basis) }));
  pass(100);
  expect(alphas()).toHaveLength(2);
  expect(alphas()[1]).toBeLessThan(1);
  pass(300);
  expect(alphas()).toEqual([1]);
  view.update(map("a", arrived, { fog: makeFog(basis) }));
  pass(600);
  view.update(map("a", arrived.slice(0, 1), { fog: makeFog() }));
  expect(alphas()).toEqual([1]);
  view.dispose();
});

test("with reduced motion nothing waits and nothing fades", async () => {
  hasMotion = false;
  const { view } = await open();
  const basis = {};
  view.update(map("a", [token("hero", null, 100)], { fog: makeFog(basis) }));
  await answer("a");
  graphics.lights = [];
  const tokens = [token("hero", null, 500), token("rat", null, 600)];
  view.update(map("a", tokens, { fog: makeFog(basis) }));
  pass(16);
  expect(graphics.lights).toHaveLength(1);
  expect(alphas()).toEqual([1, 1]);
  view.update(map("a", tokens.slice(0, 1), { fog: makeFog(basis) }));
  expect(alphas()).toEqual([1]);
  view.dispose();
});

test("2000 updates leave nothing behind", async () => {
  const { view } = await open();
  const answerAll = async () => {
    for (const request of requests.splice(0)) request.answer();
    await settle();
  };
  const bases = [{}, {}];
  const step = (i: number) =>
    map(
      `map-${Math.floor(i / 40) % 3}`,
      Array.from({ length: 5 + (i % 4) }, (_, n) => token(`t${n}`, `look-${(i + n) % 7}`, i)),
      {
        framing: i % 9 === 0 ? { x: i, y: 0, width: 300, height: 300 } : null,
        fog: i % 7 === 0 ? null : makeFog(bases[Math.floor(i / 10) % 2]),
      },
    );
  const counts: number[] = [];
  for (let i = 0; i < 2000; i++) {
    view.update(step(i));
    // Some images arrive when the scene has already changed.
    if (i % 3 === 0) await answerAll();
    pass(i % 5 === 0 ? 400 : 16);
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

test("the state of a creature changes its token, and its icons are freed with the last one", async () => {
  vi.stubGlobal("Path2D", class {});
  const { view } = await open(true);
  const tokens = [token("one", null), token("two", null, 250)];
  view.update(map("a", tokens));
  await answer("a");
  pass(50);
  const before = graphics.textures.size;
  const ids = tokens.map(({ id }) => id);
  const marks: TokenMarks = {
    vital: "dead",
    isProne: false,
    icons: [{ mark: { type: "dead" }, isPrivate: false }],
    others: 2,
  };
  view.markTokens(new Map(ids.map((id) => [id, marks])));
  // The icon and the counter, whatever the tokens.
  expect(graphics.textures.size).toBe(before + 2);
  view.markTokens(new Map(ids.slice(0, 1).map((id) => [id, marks])));
  expect(graphics.textures.size).toBe(before + 2);
  view.markTokens(new Map());
  expect(graphics.textures.size).toBe(before);
  view.markTokens(new Map(ids.map((id) => [id, marks])));
  view.dispose();
  expect(graphics.textures.size).toBe(0);
});

test("the icons stay around the lower half of a token, apart from each other", () => {
  for (const count of [1, 2, 3, 4, 5]) {
    const places = placeIcons(count, 1);
    for (const [index, { x, y, side }] of places.entries()) {
      expect(Math.max(Math.abs(x), y) + side / 2).toBeLessThanOrEqual(62);
      const next = places[index + 1];
      if (next) expect(Math.hypot(next.x - x, next.y - y)).toBeGreaterThanOrEqual(side);
    }
  }
  expect(placeIcons(1, 4)[0]?.side).toBeLessThan(placeIcons(1, 1)[0]?.side ?? 0);
});
