import {
  Matrix,
  Mesh,
  MeshGeometry,
  RenderTexture,
  Shader,
  UniformGroup,
  type Texture,
  type WebGLRenderer,
} from "pixi.js";
import type { Rect } from "./camera.ts";
import type { MapLight } from "./map-view.ts";
import { PixiLightLayer } from "./pixi-light-layer.ts";

/** What darkness and dim light leave of the image. Any color of a source must keep them in order. */
export const DARKNESS = [0.42, 0.46, 0.58] as const;
export const DIMNESS = 0.7;

const VERTEX = `
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
out vec2 vScreen;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 matrix = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((matrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
  vScreen = vec2(0.5 + 0.5 * gl_Position.x, 0.5 - 0.5 * gl_Position.y);
}`;

/**
 * The image of the map under the light, for a GM who must always see all of it: darkness is a shade.
 * The level changes the brightness without jumps, so that the smooth borders of the texture stay so.
 */
const FRAGMENT = `
precision highp float;
in vec2 vUV;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uImage;
uniform sampler2D uLight;
uniform float uIsLit;
const vec3 DARK = vec3(${DARKNESS.join()});
const float DIM = ${DIMNESS};
void main() {
  vec4 image = texture(uImage, vUV);
  if (uIsLit > 0.5) {
    vec4 light = texture(uLight, vScreen);
    vec3 color = light.rgb / max(light.a, 0.5) * mix(DIM, 1.0, max(2.0 * light.a - 1.0, 0.0));
    image.rgb *= DARK * max(1.0 - 2.0 * light.a, 0.0) + color;
  }
  finalColor = image;
}`;

interface Place {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The light on the image of the map, in a texture as large as the canvas that the tiles of the image
 * read while they are drawn. See docs/decisions/0025-light-on-the-gm-map.md.
 */
export class PixiMapLight {
  readonly #renderer: WebGLRenderer;
  readonly #texture = RenderTexture.create({ width: 1, height: 1, antialias: true });
  readonly #uniforms = new UniformGroup({ uIsLit: { value: 0, type: "f32" } });
  /** Only while there is light. */
  #layer: PixiLightLayer | null = null;
  #light: MapLight | null = null;
  #place: Place | null = null;

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
  }

  /** A part of the image, which shows the light. Destroy it with `destroyTile`. */
  createTile(image: Texture, { x, y, width, height }: Rect): Mesh<MeshGeometry, Shader> {
    const tile = new Mesh({
      geometry: new MeshGeometry({}),
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: {
          uImage: image.source,
          uSampler: image.source.style,
          uLight: this.#texture.source,
          lighting: this.#uniforms,
        },
      }),
      texture: image,
    });
    tile.position.set(x, y);
    tile.scale.set(width, height);
    return tile;
  }

  set(light: MapLight | null): void {
    if (light === this.#light) return;
    this.#light = light;
    this.#uniforms.uniforms.uIsLit = light ? 1 : 0;
    this.#place = null;
    if (light) {
      this.#layer ??= new PixiLightLayer();
      this.#layer.setIndoor(light.indoor);
      this.#layer.setLight(light);
    } else {
      this.#release();
    }
  }

  /** Draws the texture again, if the light or the view changed. In pixels of the canvas. */
  prepare(place: Place): void {
    const last = this.#place;
    if (
      !this.#layer ||
      (last?.x === place.x &&
        last.y === place.y &&
        last.scale === place.scale &&
        last.width === place.width &&
        last.height === place.height)
    ) {
      return;
    }
    this.#place = place;
    const { x, y, scale, width, height } = place;
    this.#texture.resize(width, height);
    this.#renderer.render({
      container: this.#layer.container,
      target: this.#texture,
      transform: new Matrix(scale, 0, 0, scale, x, y),
      clear: true,
      clearColor: this.#layer.clearColor,
    });
  }

  /** The browser took the graphics memory away, with the content of the texture. */
  invalidate(): void {
    this.#place = null;
  }

  destroy(): void {
    this.#layer?.destroy();
    this.#texture.destroy(true);
  }

  #release(): void {
    const layer = this.#layer;
    if (!layer) return;
    this.#layer = null;
    layer.destroy();
    this.#texture.resize(1, 1);
    // Only drawing gives the memory of the smooth borders back.
    const empty = new PixiLightLayer();
    this.#renderer.render({ container: empty.container, target: this.#texture });
    empty.destroy();
  }
}

export function destroyTile(tile: Mesh<MeshGeometry, Shader>): void {
  const { geometry, shader, texture } = tile;
  tile.destroy();
  geometry.destroy(true);
  shader?.destroy();
  texture.destroy(true);
}
