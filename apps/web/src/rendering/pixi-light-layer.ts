import type { LightLevel, Point } from "@lucerna/engine";
import { Color, Container, Mesh, MeshGeometry, Texture, type BLEND_MODES } from "pixi.js";
import { fillEvenOdd } from "./even-odd.ts";
import { toTriangles, type Triangles } from "./fans.ts";
import type { LightDrawing } from "./map-renderer.ts";

/** How light is written in the alpha channel of its texture. The shaders read it back. */
const LEVEL_ALPHA = { darkness: 0, dim: 0.5, bright: 1 } as const;
const AMBIENT_COLOR = { darkness: "#ffffff", dim: "#b9c6e6", bright: "#ffffff" } as const;
/**
 * How much of the color of a source stays. With more, the dim light of a pure red or blue would be
 * darker than darkness, and bright light would darken the map.
 */
const LIGHT_SATURATION = 0.2;

/** Triangles filled with one color, in one draw call. */
export class PixiTriangles {
  readonly mesh: Mesh<MeshGeometry>;

  constructor(color: string, alpha: number, blendMode: BLEND_MODES) {
    const geometry = new MeshGeometry({
      positions: new Float32Array(6),
      indices: new Uint32Array(3),
    });
    geometry.batchMode = "no-batch";
    this.mesh = new Mesh({ geometry, texture: Texture.WHITE, tint: color, alpha, blendMode });
    this.mesh.visible = false;
  }

  set({ positions, indices }: Triangles): void {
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

type Light = LightDrawing["lights"][number];

/**
 * What the light texture holds, in the coordinates of the map: the level in the alpha channel and the
 * color in the others. Clear the texture with `clearColor`, which is the ambient light. Only the
 * lights and the zones that are not the same objects as last time are passed to WebGL again.
 */
export class PixiLightLayer {
  readonly container = new Container();
  clearColor: [number, number, number, number] = [0, 0, 0, 0];
  readonly #zones = new PixiTriangles("#ffffff", 1, "erase");
  #indoor: ReadonlyMap<readonly Point[], Triangles> = new Map();
  #lights: ReadonlyMap<Light, readonly PixiTriangles[]> = new Map();

  constructor() {
    this.container.addChild(this.#zones.mesh);
  }

  setIndoor(polygons: readonly (readonly Point[])[]): void {
    const last = this.#indoor;
    if (polygons.length === last.size && polygons.every((polygon) => last.has(polygon))) return;
    this.#indoor = new Map(
      polygons.map((polygon) => [polygon, last.get(polygon) ?? fillEvenOdd(polygon)]),
    );
    this.#zones.set(join([...this.#indoor.values()]));
  }

  setLight({ outdoors, lights }: LightDrawing): void {
    this.clearColor = ambientColor(outdoors);
    const gone = new Map(this.#lights);
    for (const light of lights) gone.delete(light);
    const last = this.#lights;
    this.#lights = new Map(lights.map((light) => [light, last.get(light) ?? this.#add(light)]));
    for (const parts of gone.values()) for (const part of parts) part.destroy();
  }

  destroy(): void {
    this.#zones.destroy();
    for (const parts of this.#lights.values()) for (const part of parts) part.destroy();
    this.container.destroy();
  }

  /** Keeping the maximum of each channel makes the brightest light win, in any order. */
  #add({ color, lit, bright }: Light): PixiTriangles[] {
    const pale = paleColor(color);
    return (
      [
        ["dim", lit],
        ["bright", bright],
      ] as const
    ).map(([level, area]) => {
      const part = new PixiTriangles(pale, LEVEL_ALPHA[level], "max");
      part.set(toTriangles([area]));
      this.container.addChild(part.mesh);
      return part;
    });
  }
}

function join(parts: readonly Triangles[]): Triangles {
  const positions = new Float32Array(parts.reduce((sum, part) => sum + part.positions.length, 0));
  const indices = new Uint32Array(parts.reduce((sum, part) => sum + part.indices.length, 0));
  let vertex = 0;
  let index = 0;
  for (const part of parts) {
    positions.set(part.positions, 2 * vertex);
    indices.set(
      part.indices.map((i) => i + vertex),
      index,
    );
    vertex += part.positions.length / 2;
    index += part.indices.length;
  }
  return { positions, indices };
}

/** Multiplied by its alpha, as everything in the texture. */
function ambientColor(level: LightLevel): [number, number, number, number] {
  const { red, green, blue } = new Color(AMBIENT_COLOR[level]);
  const alpha = LEVEL_ALPHA[level];
  return [red * alpha, green * alpha, blue * alpha, alpha];
}

export function paleColor(color: string): string {
  const { red, green, blue } = new Color(color);
  const pale = (channel: number) => 1 - LIGHT_SATURATION * (1 - channel);
  return new Color([pale(red), pale(green), pale(blue)]).toHex();
}
