import { ImageSource as PixiImageSource, Texture, type WebGLRenderer } from "pixi.js";
import { cutDisc, loadBitmap } from "./bitmaps.ts";
import type { ImageSource } from "./map-view.ts";
import type { Retries } from "./retries.ts";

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
  /** `null` until it is loaded. */
  readonly texture: Texture | null;
  /** The first attempt ended, well or not. Never rejects. */
  readonly settled: Promise<void>;
  /** It is here, perhaps after other attempts. Never rejects. */
  readonly loaded: Promise<void>;
  release(): void;
}

interface Entry {
  texture: Texture | null;
  settled: Promise<void>;
  loaded: Promise<void>;
  uses: number;
  readonly loading: AbortController;
}

/** Token images, each loaded once however many tokens have it. */
export class TokenImages {
  readonly #renderer: WebGLRenderer;
  readonly #retries: Retries;
  readonly #entries = new Map<ImageSource, Entry>();

  constructor(renderer: WebGLRenderer, retries: Retries) {
    this.#renderer = renderer;
    this.#retries = retries;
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
      loaded: entry.loaded,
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
    const { signal } = loading;
    const first = Promise.withResolvers<void>();
    const all = Promise.withResolvers<void>();
    const entry: Entry = {
      texture: null,
      settled: first.promise,
      loaded: all.promise,
      uses: 0,
      loading,
    };
    const load = async () =>
      uploadBitmap(this.#renderer, cutDisc(await loadBitmap(source, signal)));
    this.#retries
      .run(load, signal, () => first.resolve())
      .then(
        (texture) => {
          if (signal.aborted) return texture.destroy(true);
          entry.texture = texture;
          first.resolve();
          all.resolve();
        },
        // Only when nobody needs it any more.
        () => {},
      );
    this.#entries.set(source, entry);
    return entry;
  }
}
