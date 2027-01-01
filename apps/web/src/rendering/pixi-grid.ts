import { Mesh, MeshGeometry, Shader, UniformGroup } from "pixi.js";
import type { Size } from "./camera.ts";
import type { SquareGrid } from "./squares.ts";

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

/**
 * Lines as thin at every zoom, dark with light borders to be seen on any map. They fade when the
 * squares become too small to be told apart.
 */
const FRAGMENT = `
precision highp float;
in vec2 vUV;
out vec4 finalColor;
uniform vec2 uMap;
uniform vec2 uOffset;
uniform float uSquare;
uniform float uScale;
uniform float uPixel;
void main() {
  vec2 squares = (vUV * uMap - uOffset) / uSquare;
  vec2 distances = abs(fract(squares + 0.5) - 0.5) * uSquare * uScale;
  float distance = min(distances.x, distances.y) / uPixel;
  float line = 1.0 - smoothstep(0.3, 1.1, distance);
  float border = 1.0 - smoothstep(1.1, 2.1, distance);
  float fade = smoothstep(4.0, 12.0, uSquare * uScale / uPixel);
  vec4 color = mix(vec4(vec3(0.16 * border), 0.16 * border), vec4(0.0, 0.0, 0.0, 0.6), line);
  finalColor = color * fade;
}`;

/** One rectangle, whatever the number of lines. */
export class PixiGrid {
  readonly mesh: Mesh<MeshGeometry, Shader>;
  readonly #uniforms = new UniformGroup({
    uMap: { value: new Float32Array([1, 1]), type: "vec2<f32>" },
    uOffset: { value: new Float32Array(2), type: "vec2<f32>" },
    uSquare: { value: 1, type: "f32" },
    uScale: { value: 1, type: "f32" },
    uPixel: { value: 1, type: "f32" },
  });

  constructor() {
    this.mesh = new Mesh({
      geometry: new MeshGeometry({}),
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: { grid: this.#uniforms },
      }),
    });
  }

  update(map: Size, { size, offsetX, offsetY }: SquareGrid): void {
    const { uniforms } = this.#uniforms;
    this.mesh.scale.set(map.width, map.height);
    uniforms.uMap = new Float32Array([map.width, map.height]);
    uniforms.uOffset = new Float32Array([offsetX, offsetY]);
    uniforms.uSquare = size;
  }

  /** The screen pixels for each pixel of the map and of the page. */
  setScale(scale: number, pixelRatio: number): void {
    const { uniforms } = this.#uniforms;
    uniforms.uScale = scale;
    uniforms.uPixel = pixelRatio;
  }

  destroy(): void {
    const { geometry, shader } = this.mesh;
    this.mesh.destroy();
    geometry.destroy(true);
    shader?.destroy();
  }
}
