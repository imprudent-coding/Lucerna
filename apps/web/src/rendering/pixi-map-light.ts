import {
  BufferImageSource,
  Mesh,
  MeshGeometry,
  Shader,
  UniformGroup,
  type Texture,
  type WebGLRenderer,
} from "pixi.js";
import type { Rect } from "./camera.ts";
import { toCellPixels } from "./fog-cells.ts";
import { SHADE } from "./map-shade.ts";
import type { FogCells, MapFog, MapLight } from "./map-view.ts";
import { PixiLightLayer } from "./pixi-light-layer.ts";
import { ScreenTexture, type Place } from "./pixi-screen-texture.ts";
import { PixiSightLayer } from "./pixi-sight-layer.ts";

/** Gives `vScreen`, the place on the canvas that `SHADE` asks for. */
export const VERTEX = `#version 300 es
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

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vUV;
in vec2 vScreen;
out vec4 finalColor;
uniform sampler2D uImage;
${SHADE}
void main() {
  vec4 image = texture(uImage, vUV);
  // Under the fog the shape of an image with transparent parts would tell something.
  finalColor = vec4(shade(image.rgb, vScreen), uHasFog > 0.5 ? 1.0 : image.a);
}`;

/**
 * The light and the fog on the image of the map, in textures as large as the canvas that the tiles of the image
 * read while they are drawn. So the image is never drawn without them. See docs/decisions/0025 and 0031.
 */
export class PixiMapLight {
  readonly #lightTexture: ScreenTexture;
  readonly #sightTexture: ScreenTexture;
  readonly #cells = new BufferImageSource({
    resource: new Uint8Array(4),
    width: 1,
    height: 1,
    format: "rgba8unorm",
    alphaMode: "no-premultiply-alpha",
    scaleMode: "linear",
  });
  #cellSize = 1;
  readonly #uniforms = new UniformGroup({
    uIsLit: { value: 0, type: "f32" },
    uHasFog: { value: 0, type: "f32" },
    uCellScale: { value: new Float32Array(2), type: "vec2<f32>" },
    uCellOffset: { value: new Float32Array(2), type: "vec2<f32>" },
  });
  /** What a shader with `SHADE` needs. */
  readonly resources;
  /** Only while there is light. */
  #layer: PixiLightLayer | null = null;
  #light: MapLight | null = null;
  /** Only while there is fog. */
  #sight: PixiSightLayer | null = null;
  #fog: MapFog | null = null;

  constructor(renderer: WebGLRenderer) {
    this.#lightTexture = new ScreenTexture(renderer);
    this.#sightTexture = new ScreenTexture(renderer);
    this.resources = {
      uLight: this.#lightTexture.texture.source,
      uSight: this.#sightTexture.texture.source,
      uCells: this.#cells,
      shading: this.#uniforms,
    };
  }

  /** A part of the image, which shows the light and the fog. Destroy it with `destroyTile`. */
  createTile(image: Texture, { x, y, width, height }: Rect): Mesh<MeshGeometry, Shader> {
    const tile = new Mesh({
      geometry: new MeshGeometry({}),
      shader: Shader.from({
        gl: { vertex: VERTEX, fragment: FRAGMENT },
        resources: { uImage: image.source, uSampler: image.source.style, ...this.resources },
      }),
      texture: image,
    });
    tile.position.set(x, y);
    tile.scale.set(width, height);
    return tile;
  }

  setLight(light: MapLight | null): void {
    if (light === this.#light) return;
    this.#light = light;
    this.#uniforms.uniforms.uIsLit = light ? 1 : 0;
    this.#lightTexture.invalidate();
    if (light) {
      this.#layer ??= new PixiLightLayer();
      this.#layer.setIndoor(light.indoor);
      this.#layer.setLight(light);
    } else {
      this.#layer?.destroy();
      this.#layer = null;
      this.#lightTexture.release();
    }
  }

  setFog(fog: MapFog | null): void {
    if (fog === this.#fog) return;
    const last = this.#fog;
    this.#fog = fog;
    this.#uniforms.uniforms.uHasFog = fog ? 1 : 0;
    if (!last || fog?.cells !== last.cells) this.#setCells(fog?.cells ?? null);
    this.#sightTexture.invalidate();
    if (fog) {
      this.#sight ??= new PixiSightLayer();
      this.#sight.set(fog.views);
    } else {
      this.#sight?.destroy();
      this.#sight = null;
      this.#sightTexture.release();
    }
  }

  /** Draws the textures again, if what they hold or the view changed. */
  prepare(place: Place): void {
    if (this.#layer) {
      this.#lightTexture.draw(this.#layer.container, place, this.#layer.clearColor);
    }
    if (!this.#sight) return;
    this.#sightTexture.draw(this.#sight.container, place);
    const side = place.scale * this.#cellSize;
    const { uniforms } = this.#uniforms;
    uniforms.uCellScale = new Float32Array([place.width / side, place.height / side]);
    uniforms.uCellOffset = new Float32Array([-place.x / side, -place.y / side]);
  }

  /** The browser took the graphics memory away, with the content of the textures. */
  invalidate(): void {
    this.#lightTexture.invalidate();
    this.#sightTexture.invalidate();
  }

  destroy(): void {
    this.#layer?.destroy();
    this.#sight?.destroy();
    this.#lightTexture.destroy();
    this.#sightTexture.destroy();
    this.#cells.destroy();
  }

  #setCells(cells: FogCells | null): void {
    const { cellSize, width, height, pixels } = toCellPixels(cells);
    this.#cellSize = cellSize;
    this.#cells.resource = pixels;
    this.#cells.resize(width, height);
    this.#cells.update();
  }
}

export function destroyTile(tile: Mesh<MeshGeometry, Shader>): void {
  const { geometry, shader, texture } = tile;
  tile.destroy();
  geometry.destroy(true);
  shader?.destroy();
  texture.destroy(true);
}
