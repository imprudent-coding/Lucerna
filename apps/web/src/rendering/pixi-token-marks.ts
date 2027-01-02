import { Container, Graphics, Sprite, type Texture, type WebGLRenderer } from "pixi.js";
import { drawingOf, type IconDrawing } from "../markers/icons.ts";
import type { TokenMarks } from "../markers/seriousness.ts";
import { uploadBitmap } from "./pixi-textures.ts";
import { drawIcon, placeIcons } from "./token-icons.ts";

const INK = "#15120f";
const BAD = "#ff5a4a";
const COUNTER = "#f4ecdf";

/** The icons in the graphics memory, each once however many tokens have it. */
export class IconTextures {
  readonly #renderer: WebGLRenderer;
  readonly #entries = new Map<string, { texture: Texture; uses: number }>();

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer;
  }

  /** To be released with its key. */
  use(drawing: IconDrawing, isPrivate: boolean): { key: string; texture: Texture } {
    const key = JSON.stringify([drawing, isPrivate]);
    let entry = this.#entries.get(key);
    if (!entry) {
      entry = { texture: uploadBitmap(this.#renderer, drawIcon(drawing, isPrivate)), uses: 0 };
      this.#entries.set(key, entry);
    }
    entry.uses++;
    return { key, texture: entry.texture };
  }

  release(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry || --entry.uses > 0) return;
    entry.texture.destroy(true);
    this.#entries.delete(key);
  }
}

/** The icons of a token, and the sign across the one of who is down or dead. */
export class PixiTokenMarks {
  readonly container = new Container();
  readonly #textures: IconTextures;
  readonly #icons = new Container();
  #sign: Graphics | null = null;
  #keys: string[] = [];
  #drawn = "";

  constructor(textures: IconTextures) {
    this.#textures = textures;
    this.container.addChild(this.#icons);
  }

  update(marks: TokenMarks | null, tokenSize: number): void {
    const next = JSON.stringify([marks, tokenSize]);
    if (next === this.#drawn) return;
    this.#drawn = next;
    this.#sign?.destroy();
    this.#sign = marks && signOf(marks.vital);
    if (this.#sign) this.container.addChildAt(this.#sign, 0);

    const old = this.#keys;
    const drawings = (marks?.icons ?? []).map(({ mark, isPrivate }) => ({ drawing: drawingOf(mark), isPrivate })); // prettier-ignore
    const { others = 0 } = marks ?? {};
    if (others > 0) {
      drawings.push({ drawing: { color: COUNTER, parts: [], text: `+${others}` }, isPrivate: false }); // prettier-ignore
    }
    const used = drawings.map(({ drawing, isPrivate }) => this.#textures.use(drawing, isPrivate));
    this.#keys = used.map(({ key }) => key);
    for (const icon of this.#icons.removeChildren()) icon.destroy();
    for (const [index, { x, y, side }] of placeIcons(used.length, tokenSize).entries()) {
      const texture = used[index]?.texture;
      if (texture) this.#icons.addChild(new Sprite({ texture, anchor: 0.5, x, y, width: side, height: side })); // prettier-ignore
    }
    // After the new ones, so that an icon that stays is not made again.
    for (const key of old) this.#textures.release(key);
  }

  /** The container is destroyed by the token. */
  release(): void {
    for (const key of this.#keys.splice(0)) this.#textures.release(key);
  }
}

/** A heartbeat for who can still be saved, and a cross for who cannot. They are read without the color. */
function signOf(vital: TokenMarks["vital"]): Graphics | null {
  if (vital !== "down" && vital !== "dead") return null;
  const sign = new Graphics();
  for (const style of [
    { width: 15, color: INK },
    { width: 8.5, color: BAD },
  ]) {
    // prettier-ignore
    if (vital === "dead") sign.moveTo(-31, -31).lineTo(31, 31).moveTo(31, -31).lineTo(-31, 31);
    else sign.moveTo(-47, -2).lineTo(-20, -2).lineTo(-8, -27).lineTo(9, 21).lineTo(20, -2).lineTo(47, -2); // prettier-ignore
    sign.stroke({ ...style, cap: "round", join: "round" });
  }
  return sign;
}
