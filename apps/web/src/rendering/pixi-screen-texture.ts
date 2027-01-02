import { Container, Matrix, RenderTexture, type WebGLRenderer } from "pixi.js";

/** Where the map is on the canvas, in its pixels. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly width: number;
  readonly height: number;
}

/** A texture as large as the canvas, with something drawn where it is on the screen. */
export class ScreenTexture {
  readonly texture = RenderTexture.create({ width: 1, height: 1, antialias: true });
  readonly #renderer: WebGLRenderer;
  /** That of the last drawing, if it is still right. */
  #place: Place | null = null;

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
  }

  invalidate(): void {
    this.#place = null;
  }

  /** Does nothing if the content and the place are those of the last time. */
  draw(
    container: Container,
    place: Place,
    clearColor: [number, number, number, number] = [0, 0, 0, 0],
  ): void {
    const last = this.#place;
    if (
      last?.x === place.x &&
      last.y === place.y &&
      last.scale === place.scale &&
      last.width === place.width &&
      last.height === place.height
    ) {
      return;
    }
    this.#place = place;
    const { x, y, scale, width, height } = place;
    this.texture.resize(width, height);
    this.#renderer.render({
      container,
      target: this.texture,
      transform: new Matrix(scale, 0, 0, scale, x, y),
      clear: true,
      clearColor,
    });
  }

  /** Gives the memory back. */
  release(): void {
    this.#place = null;
    this.texture.resize(1, 1);
    // Only drawing gives the memory of the smooth borders back.
    const empty = new Container();
    this.#renderer.render({ container: empty, target: this.texture });
    empty.destroy();
  }

  destroy(): void {
    this.texture.destroy(true);
  }
}
