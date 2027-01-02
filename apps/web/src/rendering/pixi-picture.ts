import { Container, type Mesh, type MeshGeometry, type Shader, type WebGLRenderer } from "pixi.js";
import { loadBitmap } from "./bitmaps.ts";
import type { Size } from "./camera.ts";
import type { ImageSource } from "./map-view.ts";
import { destroyTile, type PixiMapLight } from "./pixi-map-light.ts";
import { uploadBitmap } from "./pixi-textures.ts";
import type { Retries } from "./retries.ts";
import { splitIntoTiles } from "./tiles.ts";

/** The map image, in tiles that every graphics card accepts. */
export class PixiPicture {
  /** As large as the map. */
  readonly container = new Container<Mesh<MeshGeometry, Shader>>();
  readonly #renderer: WebGLRenderer;
  readonly #light: PixiMapLight;
  readonly #retries: Retries;
  #loading: AbortController | null = null;
  #pixels: Size | null = null;

  constructor(renderer: WebGLRenderer, light: PixiMapLight, retries: Retries) {
    this.#renderer = renderer;
    this.#light = light;
    this.#retries = retries;
  }

  /**
   * Replaces the image. The old one disappears at once, and the new one appears when it is complete.
   * It is tried again when it fails. Returns false if it was replaced in the meantime.
   */
  async load(
    source: ImageSource,
    size: Size,
    onFailure: (error: unknown) => void,
  ): Promise<boolean> {
    this.clear();
    const loading = new AbortController();
    this.#loading = loading;
    const { signal } = loading;
    try {
      await this.#retries.run(() => this.#loadTiles(source, signal), signal, onFailure);
    } catch (error) {
      if (signal.aborted) return false;
      throw error;
    }
    this.resize(size);
    this.container.visible = true;
    return true;
  }

  async #loadTiles(source: ImageSource, signal: AbortSignal): Promise<void> {
    this.#removeTiles();
    const image = await loadBitmap(source, signal);
    try {
      for (const part of splitIntoTiles(image)) {
        const { x, y, width, height } = part;
        const tile = await createImageBitmap(image, x, y, width, height);
        if (signal.aborted) tile.close();
        signal.throwIfAborted();
        this.container.addChild(this.#light.createTile(uploadBitmap(this.#renderer, tile), part));
      }
      this.#pixels = { width: image.width, height: image.height };
    } finally {
      image.close();
    }
  }

  /** The size of the map in the model, which is that of the file unless a smaller copy is shown. */
  resize({ width, height }: Size): void {
    if (this.#pixels) {
      this.container.scale.set(width / this.#pixels.width, height / this.#pixels.height);
    }
  }

  clear(): void {
    this.#loading?.abort();
    this.#loading = null;
    this.#pixels = null;
    this.container.visible = false;
    this.#removeTiles();
  }

  #removeTiles(): void {
    for (const tile of this.container.removeChildren()) destroyTile(tile);
  }
}
