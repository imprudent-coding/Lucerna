import type { Segment } from "@lucerna/engine";
import {
  Color,
  Container,
  Graphics,
  Matrix,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Shader,
  Text,
  Texture,
  UniformGroup,
  WebGLRenderer,
  type BLEND_MODES,
} from "pixi.js";
// Lets PixiJS work under a content security policy without `unsafe-eval`.
import "pixi.js/unsafe-eval";
import { toTriangles } from "./fans.ts";
import type {
  Area,
  DoorDrawing,
  LightDrawing,
  MapDrawing,
  MapRenderer,
  SightDrawing,
  TokenDrawing,
} from "./map-renderer.ts";

const COLORS = {
  outdoors: "#66734f",
  indoors: "#a8977c",
  grid: "#000000",
  wall: "#2b221b",
  door: "#8f4a1c",
  secretDoor: "#a03fb0",
  window: "#8fd0ee",
  ink: "#15120f",
  selection: "#ffffff",
} as const;

/** How light is written in the alpha channel of its texture. The shader reads it back. */
const LEVEL_ALPHA = { darkness: 0, dim: 0.5, bright: 1 } as const;
const AMBIENT_COLOR = { darkness: "#ffffff", dim: "#b9c6e6", bright: "#ffffff" } as const;
/** How much of the color of a source stays: a pure color would hide that of the map. */
const LIGHT_SATURATION = 0.6;
/** Tokens stay readable even in darkness, because one's own is always visible. */
const TOKEN_BRIGHTNESS = { darkness: 0.45, dim: 0.7, bright: 1 } as const;

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((matrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

/** Decides every pixel from the three textures. See docs/decisions/0008-map-rendering.md. */
const FRAGMENT = `
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uMap;
uniform sampler2D uLight;
uniform sampler2D uSight;
uniform float uFog;
void main() {
  vec3 map = texture(uMap, vUV).rgb;
  vec4 light = texture(uLight, vUV);
  vec4 sight = texture(uSight, vUV);
  bool isDark = light.a < 0.25;
  bool isBright = light.a > 0.75;
  vec3 lit = map * light.rgb / max(light.a, 0.01);
  vec3 color = vec3(0.0);
  if (uFog < 0.5) {
    color = isDark ? map * vec3(0.3, 0.32, 0.4) : lit * (isBright ? 1.0 : 0.5);
  } else if (sight.g > 0.5) {
    color = isDark ? vec3(0.5 * dot(map, vec3(0.299, 0.587, 0.114))) : lit;
  } else if (sight.r > 0.5 && !isDark) {
    color = lit * (isBright ? 1.0 : 0.5);
  }
  finalColor = vec4(color, 1.0);
}`;

/** Areas filled with one color, in one draw call. */
class Fans {
  readonly mesh: Mesh<MeshGeometry>;

  constructor(color: string, alpha: number, blendMode: BLEND_MODES) {
    const geometry = new MeshGeometry({
      positions: new Float32Array(6),
      indices: new Uint32Array(3),
    });
    geometry.batchMode = "no-batch";
    this.mesh = new Mesh({ geometry, texture: Texture.WHITE, tint: color, alpha, blendMode });
  }

  set(areas: readonly Area[]): void {
    const { positions, indices } = toTriangles(areas);
    this.mesh.visible = indices.length > 0;
    if (!this.mesh.visible) return;
    const { geometry } = this.mesh;
    // The texture is plain white, so any coordinates in it do, but there must be enough of them.
    if (geometry.uvs.length < positions.length) geometry.uvs = new Float32Array(positions.length);
    geometry.positions = positions;
    geometry.indices = indices;
  }

  destroy(): void {
    const { geometry } = this.mesh;
    this.mesh.destroy();
    geometry.destroy(true);
  }
}

class TokenShape {
  readonly container = new Container();
  readonly #body: Graphics;
  readonly #ring: Graphics;
  readonly #radius: number;

  constructor({ radius, label }: TokenDrawing) {
    this.#radius = radius;
    this.#body = new Graphics().circle(0, 0, radius).fill("#ffffff");
    this.#ring = new Graphics()
      .circle(0, 0, radius)
      .stroke({ width: radius * 0.2, color: COLORS.selection });
    const outline = new Graphics()
      .circle(0, 0, radius)
      .stroke({ width: radius * 0.1, color: COLORS.ink });
    const text = new Text({
      text: label,
      anchor: 0.5,
      style: { fontFamily: "system-ui, sans-serif", fontSize: radius * 1.2, fill: COLORS.ink },
    });
    this.container.addChild(this.#body, outline, this.#ring, text);
  }

  /** False if the token needs another shape. */
  set({ position, radius, color, level, isGray, isSelected }: TokenDrawing): boolean {
    if (radius !== this.#radius) return false;
    this.container.position.set(...position);
    this.#body.tint = shade(color, TOKEN_BRIGHTNESS[level], isGray);
    this.#ring.visible = isSelected;
    return true;
  }

  destroy(): void {
    this.container.destroy({ children: true, texture: true, textureSource: true });
  }
}

export class PixiMapRenderer implements MapRenderer {
  readonly #renderer: WebGLRenderer<HTMLCanvasElement>;
  readonly #stage = new Container();
  readonly #tokens = new Container();
  readonly #shapes = new Map<string, TokenShape>();
  readonly #quad: Mesh<MeshGeometry, Shader>;
  readonly #uniforms = new UniformGroup({ uFog: { value: 1, type: "f32" } });

  readonly #mapLayer = new Container();
  readonly #ground = new Graphics();
  readonly #doors = new Graphics();
  readonly #ambient = new Graphics();
  readonly #indoor = new Graphics({ blendMode: "erase" });
  readonly #lightLayer = new Container();
  #lightFans: Fans[] = [];
  readonly #sightLayer = new Container();
  // Red and green of the same texture. A sum keeps the two apart where they overlap.
  readonly #sightFans = new Fans("#ff0000", 1, "add");
  readonly #darkvisionFans = new Fans("#00ff00", 1, "add");

  // Of the same size as the canvas, so each of their pixels is one pixel on the screen.
  readonly #mapTexture = RenderTexture.create({ antialias: true });
  readonly #lightTexture = RenderTexture.create({});
  readonly #sightTexture = RenderTexture.create({});
  /** The textures that `draw` must redo. */
  readonly #stale = new Set(["map", "light", "sight"]);
  #mapSize = { width: 1, height: 1, gridSize: 1 };

  static async create(): Promise<PixiMapRenderer> {
    const renderer = new WebGLRenderer<HTMLCanvasElement>();
    await renderer.init({ antialias: true, backgroundColor: "#000000", autoDensity: true });
    return new PixiMapRenderer(renderer);
  }

  private constructor(renderer: WebGLRenderer<HTMLCanvasElement>) {
    this.#renderer = renderer;
    this.#quad = new Mesh({
      geometry: new MeshGeometry({}),
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: {
          uMap: this.#mapTexture.source,
          uLight: this.#lightTexture.source,
          uSight: this.#sightTexture.source,
          composition: this.#uniforms,
        },
      }),
    });
    this.#stage.addChild(this.#quad, this.#tokens);
    this.#mapLayer.addChild(this.#ground, this.#doors);
    this.#lightLayer.addChild(this.#ambient, this.#indoor);
    this.#sightLayer.addChild(this.#sightFans.mesh, this.#darkvisionFans.mesh);
    this.canvas.addEventListener("webglcontextrestored", this.#restore);
  }

  get canvas(): HTMLCanvasElement {
    return this.#renderer.canvas;
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.#renderer.resize(width, height, pixelRatio);
    const { canvas } = this;
    for (const texture of [this.#mapTexture, this.#lightTexture, this.#sightTexture]) {
      texture.resize(canvas.width, canvas.height);
    }
    this.#invalidateAll();
  }

  setMap(map: MapDrawing): void {
    const { width, height, gridSize } = map;
    this.#mapSize = { width, height, gridSize };
    drawGround(this.#ground.clear(), map);
    this.#indoor.clear();
    for (const polygon of map.indoor) this.#indoor.poly(polygon.flat()).fill("#ffffff");
    this.#invalidateAll();
  }

  setDoors(doors: readonly DoorDrawing[]): void {
    this.#doors.clear();
    const { gridSize } = this.#mapSize;
    for (const { segment, isOpen } of doors) {
      drawLines(this.#doors, [isOpen ? swingOpen(segment) : segment], {
        color: COLORS.door,
        width: gridSize * (isOpen ? 0.14 : 0.22),
      });
    }
    this.#stale.add("map");
  }

  setLight({ outdoors, lights }: LightDrawing): void {
    const { width, height } = this.#mapSize;
    this.#ambient.clear().rect(0, 0, width, height);
    this.#ambient.fill({ color: AMBIENT_COLOR[outdoors], alpha: LEVEL_ALPHA[outdoors] });

    for (const fans of this.#lightFans) fans.destroy();
    // Keeping the maximum of each channel makes the brightest light win, in any order.
    this.#lightFans = lights.flatMap(({ color, lit, bright }) =>
      (
        [
          ["dim", lit],
          ["bright", bright],
        ] as const
      ).map(([level, area]) => {
        const fans = new Fans(paleColor(color), LEVEL_ALPHA[level], "max");
        fans.set([area]);
        return fans;
      }),
    );
    for (const { mesh } of this.#lightFans) this.#lightLayer.addChild(mesh);
    this.#stale.add("light");
  }

  setSight(sight: SightDrawing | null): void {
    this.#uniforms.uniforms.uFog = sight === null ? 0 : 1;
    this.#sightFans.set(sight?.sight ?? []);
    this.#darkvisionFans.set(sight?.darkvision ?? []);
    this.#stale.add("sight");
  }

  setTokens(tokens: readonly TokenDrawing[]): void {
    const gone = new Set(this.#shapes.keys());
    for (const token of tokens) {
      let shape = this.#shapes.get(token.id);
      if (!shape?.set(token)) {
        shape?.destroy();
        shape = new TokenShape(token);
        shape.set(token);
        this.#shapes.set(token.id, shape);
        this.#tokens.addChild(shape.container);
      }
      gone.delete(token.id);
    }
    for (const id of gone) {
      this.#shapes.get(id)?.destroy();
      this.#shapes.delete(id);
    }
  }

  draw(): void {
    const { width, height } = this.#mapSize;
    const { canvas } = this;
    this.#redo("map", this.#mapLayer, this.#mapTexture);
    this.#redo("light", this.#lightLayer, this.#lightTexture);
    this.#redo("sight", this.#sightLayer, this.#sightTexture);
    this.#quad.scale.set(width, height);
    const { resolution } = this.#renderer;
    this.#stage.scale.set(canvas.width / resolution / width, canvas.height / resolution / height);
    this.#renderer.render({ container: this.#stage });
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextrestored", this.#restore);
    for (const shape of this.#shapes.values()) shape.destroy();
    for (const fans of [...this.#lightFans, this.#sightFans, this.#darkvisionFans]) fans.destroy();
    const { geometry, shader } = this.#quad;
    this.#stage.destroy({ children: true });
    geometry.destroy(true);
    shader?.destroy();
    this.#mapLayer.destroy({ children: true });
    this.#lightLayer.destroy({ children: true });
    this.#sightLayer.destroy();
    for (const texture of [this.#mapTexture, this.#lightTexture, this.#sightTexture]) {
      texture.destroy(true);
    }
    this.#renderer.destroy({ removeView: true });
  }

  #redo(name: string, container: Container, target: RenderTexture): void {
    if (!this.#stale.delete(name)) return;
    const { width, height } = this.#mapSize;
    const transform = new Matrix().scale(target.width / width, target.height / height);
    this.#renderer.render({ container, target, transform, clear: true, clearColor: [0, 0, 0, 0] });
  }

  #invalidateAll(): void {
    for (const name of ["map", "light", "sight"]) this.#stale.add(name);
  }

  /** When the browser takes the graphics memory away, the content of the textures is lost. */
  readonly #restore = () => {
    this.#invalidateAll();
    this.draw();
  };
}

function drawGround(graphics: Graphics, map: MapDrawing): void {
  const { width, height, gridSize } = map;
  graphics.rect(0, 0, width, height).fill(COLORS.outdoors);
  for (const polygon of map.indoor) graphics.poly(polygon.flat()).fill(COLORS.indoors);

  for (let x = 0; x <= width; x += gridSize) graphics.moveTo(x, 0).lineTo(x, height);
  for (let y = 0; y <= height; y += gridSize) graphics.moveTo(0, y).lineTo(width, y);
  graphics.stroke({ width: gridSize * 0.03, color: COLORS.grid, alpha: 0.2 });

  for (const { position, color } of map.lights) {
    graphics.circle(...position, gridSize * 0.15).fill(color);
    graphics.circle(...position, gridSize * 0.15).stroke({ width: 2, color: COLORS.ink });
  }

  const wall = { color: COLORS.wall, width: gridSize * 0.16 };
  drawLines(graphics, [...map.walls, ...map.windows], wall);
  drawLines(graphics, map.windows, { color: COLORS.window, width: wall.width / 2 });
  drawLines(graphics, map.secretDoors, { ...wall, color: COLORS.secretDoor });
}

function drawLines(
  graphics: Graphics,
  segments: readonly Segment[],
  style: { color: string; width: number },
): void {
  if (segments.length === 0) return;
  for (const { ax, ay, bx, by } of segments) graphics.moveTo(ax, ay).lineTo(bx, by);
  graphics.stroke({ ...style, cap: "round" });
}

/** The leaf of an open door, turned by a right angle around its first end. */
function swingOpen({ ax, ay, bx, by }: Segment): Segment {
  return { ax, ay, bx: ax - (by - ay), by: ay + (bx - ax) };
}

function paleColor(color: string): string {
  const { red, green, blue } = new Color(color);
  const pale = (channel: number) => 1 - LIGHT_SATURATION * (1 - channel);
  return new Color([pale(red), pale(green), pale(blue)]).toHex();
}

function shade(color: string, brightness: number, isGray: boolean): string {
  const { red, green, blue } = new Color(color);
  const gray = 0.299 * red + 0.587 * green + 0.114 * blue;
  const channels = isGray ? [gray, gray, gray] : [red, green, blue];
  return new Color(channels.map((channel) => channel * brightness)).toHex();
}
