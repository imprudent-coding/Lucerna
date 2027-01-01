import { ImageSource as PixiImageSource, Texture, type WebGLRenderer } from "pixi.js";
import { cutDisc, loadBitmap } from "./bitmaps.ts";
import type { ImageSource } from "./map-view.ts";

/** Copies a bitmap to the graphics memory and closes it. */
export function uploadBitmap(renderer: WebGLRenderer, bitmap: ImageBitmap): Texture {
  const source = new PixiImageSource({
    resource: bitmap,
    autoGenerateMipmaps: true,
    scaleMode: "linear",
    mipmapFilter: "linear",
    // PixiJS frees what has not been drawn for a while, and could not copy a closed bitmap again.
    autoGarbageCollect: false,
  });
  renderer.texture.initSource(source);
  bitmap.close();
  return new Texture({ source });
}

/** A use of a token image, until it is released. */
export interface TokenImage {
  /** `null` while it loads, or if it cannot be loaded. */
  readonly texture: Texture | null;
  /** Never rejects. */
  readonly settled: Promise<void>;
  release(): void;
}

interface Entry {
  texture: Texture | null;
  settled: Promise<void>;
  uses: number;
  readonly loading: AbortController;
}

/** Token images, each loaded once however many tokens have it. */
export class TokenImages {
  readonly #renderer: WebGLRenderer;
  readonly #entries = new Map<ImageSource, Entry>();

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
  }

  use(source: ImageSource): TokenImage {
    const entry = this.#entries.get(source) ?? this.#load(source);
    entry.uses++;
    let isReleased = false;
    return {
      get texture() {
        return entry.texture;
      },
      settled: entry.settled,
      release: () => {
        if (isReleased) return;
        isReleased = true;
        if (--entry.uses > 0) return;
        entry.loading.abort();
        entry.texture?.destroy(true);
        if (this.#entries.get(source) === entry) this.#entries.delete(source);
      },
    };
  }

  #load(source: ImageSource): Entry {
    const loading = new AbortController();
    const entry: Entry = { texture: null, settled: Promise.resolve(), uses: 0, loading };
    entry.settled = loadBitmap(source, loading.signal)
      .then((bitmap) => {
        entry.texture = uploadBitmap(this.#renderer, cutDisc(bitmap));
      })
      .catch(() => {
        // The initials stay. The next token with this image tries again.
        if (this.#entries.get(source) === entry) this.#entries.delete(source);
      });
    this.#entries.set(source, entry);
    return entry;
  }
}
