import { BufferImageSource, Mesh, MeshGeometry, Shader, UniformGroup } from "pixi.js";
import type { Size } from "./camera.ts";
import { toCellPixels } from "./fog-cells.ts";
import type { FogMarks } from "./map-view.ts";
import { VERTEX } from "./pixi-map-light.ts";

/**
 * Stripes where the GM covered the map, dots where it is revealed, both with a border. Light never makes a
 * pattern, so the two cannot be confused. Lengths are in pixels of the page, the same at every zoom.
 */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uCells;
uniform vec2 uMap;
uniform float uCellSize;
uniform float uScale;
uniform float uPixel;
uniform float uStrength;
const vec3 COVERED = vec3(0.95, 0.55, 0.84);
const vec3 REVEALED = vec3(0.56, 0.95, 0.87);
const vec3 INK = vec3(0.08, 0.05, 0.09);

/** Covered in x and revealed in y. Beyond the borders of the map, as at the border. */
vec2 cellAt(ivec2 cell) {
  vec2 stored = texelFetch(uCells, clamp(cell, ivec2(0), textureSize(uCells, 0) - 1), 0).rg;
  return vec2(1.0 - stored.y, stored.x);
}

float border(ivec2 cell, vec2 own, vec2 inside, float side) {
  float nearest = 1e6;
  if (cellAt(cell - ivec2(1, 0)) != own) nearest = min(nearest, inside.x);
  if (cellAt(cell + ivec2(1, 0)) != own) nearest = min(nearest, side - inside.x);
  if (cellAt(cell - ivec2(0, 1)) != own) nearest = min(nearest, inside.y);
  if (cellAt(cell + ivec2(0, 1)) != own) nearest = min(nearest, side - inside.y);
  return 1.0 - smoothstep(1.5, 1.5 + 1.0 / uPixel, nearest);
}

vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}

void main() {
  vec2 place = vUV * uMap / uCellSize;
  ivec2 cell = ivec2(floor(place));
  vec2 own = cellAt(cell);
  if (own.x + own.y < 0.5) discard;
  float side = uCellSize * uScale / uPixel;
  vec2 page = place * side;
  float soft = 1.0 / uPixel;
  float line = border(cell, own, fract(place) * side, side);
  vec4 color;
  if (own.x > 0.5) {
    float away = abs(fract((page.x + page.y) / 14.0) - 0.5) * 14.0 * 0.7071;
    float stripe = 1.0 - smoothstep(1.2, 1.2 + soft, away);
    color = over(vec4(COVERED, 1.0) * max(stripe * 0.75, line), vec4(INK, 1.0) * 0.5);
  } else {
    float away = length((fract(page / 14.0) - 0.5) * 14.0);
    float dot = 1.0 - smoothstep(1.8, 1.8 + soft, away);
    float halo = 1.0 - smoothstep(3.0, 3.0 + soft, away);
    color = over(vec4(REVEALED, 1.0) * max(dot, line), vec4(INK, 1.0) * halo * 0.7);
  }
  finalColor = color * uStrength;
}`;

/** What is left of the marks while the GM does not paint. */
const FAINT = 0.55;

/** The fog that the GM painted, over the map and under what the tools draw. */
export class PixiFogMarks {
  readonly mesh: Mesh<MeshGeometry, Shader>;
  readonly #cells = new BufferImageSource({
    resource: new Uint8Array(4),
    width: 1,
    height: 1,
    format: "rgba8unorm",
    alphaMode: "no-premultiply-alpha",
    scaleMode: "nearest",
  });
  readonly #uniforms = new UniformGroup({
    uMap: { value: new Float32Array([1, 1]), type: "vec2<f32>" },
    uCellSize: { value: 1, type: "f32" },
    uScale: { value: 1, type: "f32" },
    uPixel: { value: 1, type: "f32" },
    uStrength: { value: 1, type: "f32" },
  });

  constructor() {
    this.mesh = new Mesh({
      geometry: new MeshGeometry({}),
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: { uCells: this.#cells, marks: this.#uniforms },
      }),
    });
  }

  update({ cells, isStrong }: FogMarks): void {
    const { cellSize, width, height, pixels } = toCellPixels(cells);
    this.#cells.resource = pixels;
    this.#cells.resize(width, height);
    this.#cells.update();
    this.#uniforms.uniforms.uCellSize = cellSize;
    this.#uniforms.uniforms.uStrength = isStrong ? 1 : FAINT;
  }

  /** The screen pixels for each pixel of the map and of the page. */
  place(map: Size, scale: number, pixelRatio: number): void {
    this.mesh.scale.set(map.width, map.height);
    const { uniforms } = this.#uniforms;
    uniforms.uMap = new Float32Array([map.width, map.height]);
    uniforms.uScale = scale;
    uniforms.uPixel = pixelRatio;
  }

  destroy(): void {
    const { geometry, shader } = this.mesh;
    this.mesh.destroy();
    geometry.destroy(true);
    shader?.destroy();
    this.#cells.destroy();
  }
}
