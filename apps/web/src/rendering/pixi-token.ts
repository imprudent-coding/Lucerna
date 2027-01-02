import { Container, Graphics, Sprite, type Texture, type WebGLRenderer } from "pixi.js";
import { drawInitials } from "./bitmaps.ts";
import { toInitials } from "./initials.ts";
import type { ImageSource, MapToken } from "./map-view.ts";
import { uploadBitmap, type TokenImage, type TokenImages } from "./pixi-textures.ts";

/** The parts of a token are laid out as if its side were 100. */
const SIDE = 100;
const RADIUS = 42;
const INK = "#15120f";
const SELECTION = "#ffffff";
const FOCUS = "#ffc14d";
/** The turn of its creature, to be found at once on a TV. */
const ACTIVE = "#ffc14d";
const UNSEEN = "#f4ecdf";
const HIDDEN_ALPHA = 0.5;
const FADE_MS = 300;

/** What covers the initials: an image, or nothing. */
interface Cover {
  readonly image: TokenImage | null;
  readonly sprite: Sprite | null;
  readonly start: number;
}

export interface TokenContext {
  readonly renderer: WebGLRenderer;
  readonly images: TokenImages;
  readonly hasMotion: () => boolean;
  /** Something changed, such as an image that has arrived. */
  readonly requestFrame: () => void;
}

export class PixiToken {
  readonly container = new Container();
  readonly #context: TokenContext;
  /** What fades when the token is hidden. The marks around it stay readable. */
  readonly #body = new Container();
  readonly #initials = new Sprite({ anchor: 0.5, width: 2 * RADIUS, height: 2 * RADIUS });
  readonly #covers = new Container();
  readonly #ring = new Graphics().circle(0, 0, RADIUS).stroke({ width: 5, color: "#ffffff" });
  readonly #hidden = dashedCircle(RADIUS, 12);
  readonly #selection = outline(RADIUS + 5, SELECTION);
  readonly #focus = outline(RADIUS + 11, FOCUS);
  readonly #active = new Graphics()
    .circle(0, 0, RADIUS + 9)
    .stroke({ width: 18, color: INK })
    .circle(0, 0, RADIUS + 9)
    .stroke({ width: 12, color: ACTIVE });
  readonly #unseen = crossedEye();
  #token: MapToken | null = null;
  #initialsTexture: Texture | null = null;
  /** The last one is the current one. The one before it, if any, is being replaced. */
  #stack: Cover[] = [];
  /** An image that is not ready yet, or that failed and is tried again. */
  #next: TokenImage | null = null;

  constructor(context: TokenContext) {
    this.#context = context;
    this.#body.addChild(this.#initials, this.#covers, this.#ring);
    this.container.addChild(
      this.#body,
      this.#active,
      this.#hidden,
      this.#selection,
      this.#focus,
      this.#unseen,
    );
  }

  update(token: MapToken, gridSize: number): void {
    const last = this.#token;
    this.#token = token;
    this.container.scale.set((token.size * gridSize) / SIDE);
    if (token === last) return;
    this.#body.alpha = token.isHidden ? HIDDEN_ALPHA : 1;
    this.#ring.tint = token.color;
    this.#hidden.visible = token.isHidden;
    this.#unseen.visible = token.isUnseen ?? false;
    // As large as on a token of one square.
    this.#unseen.scale.set(Math.min(1, 1 / token.size));
    this.#active.visible = token.isActive ?? false;
    this.#selection.visible = token.isSelected;
    this.#focus.visible = token.isFocused;
    const initials = toInitials(token.name);
    if (!last || initials !== toInitials(last.name)) {
      const texture = uploadBitmap(this.#context.renderer, drawInitials(initials));
      this.#initials.texture = texture;
      this.#initialsTexture?.destroy(true);
      this.#initialsTexture = texture;
    }
    if (token.image !== (last?.image ?? null)) this.#changeImage(token.image, last === null);
  }

  /** Goes on with the change of image. Returns false when it is complete. */
  animate(now: number): boolean {
    const [current, previous] = [this.#stack.at(-1), this.#stack.at(-2)];
    // The initials would show through a token that is not opaque.
    this.#initials.visible = previous !== undefined || !current?.sprite;
    if (!current || !previous) return false;
    const progress = this.#context.hasMotion() ? Math.min((now - current.start) / FADE_MS, 1) : 1;
    if (current.sprite) current.sprite.alpha = progress;
    else if (previous.sprite) previous.sprite.alpha = 1 - progress;
    if (progress < 1) return true;
    this.#drop(1);
    this.#initials.visible = current.sprite === null;
    return false;
  }

  destroy(): void {
    this.#next?.release();
    this.#next = null;
    this.#drop(0);
    this.container.destroy({ children: true });
    this.#initialsTexture?.destroy(true);
  }

  #changeImage(image: ImageSource | null, isNew: boolean): void {
    this.#next?.release();
    this.#next = null;
    if (image === null) {
      this.#show(null);
      return;
    }
    const next = this.#context.images.use(image);
    if (next.texture) {
      this.#show(next, isNew);
      return;
    }
    this.#next = next;
    const follow = () => {
      if (this.#next !== next) return;
      if (next.texture) {
        this.#next = null;
        this.#show(next);
      } else {
        this.#show(null);
      }
      this.#context.requestFrame();
    };
    void next.settled.then(follow);
    void next.loaded.then(follow);
  }

  #show(image: TokenImage | null, isInstant = false): void {
    const texture = image?.texture;
    const sprite = texture
      ? new Sprite({ texture, anchor: 0.5, width: 2 * RADIUS, height: 2 * RADIUS })
      : null;
    // A change during another one starts from the image that was arriving.
    this.#drop(1);
    const isFirst = this.#stack.length === 0;
    if (isFirst && sprite === null) return;
    const start = isInstant ? -Infinity : performance.now();
    if (isFirst) this.#stack.push({ image: null, sprite: null, start });
    const [current] = this.#stack;
    if (current?.sprite) current.sprite.alpha = 1;
    if (sprite) {
      sprite.alpha = 0;
      this.#covers.addChild(sprite);
    }
    this.#stack.push({ image, sprite, start });
  }

  /** Forgets all the covers but the last `count`. */
  #drop(count: number): void {
    for (const { sprite, image } of this.#stack.splice(0, this.#stack.length - count)) {
      sprite?.destroy();
      image?.release();
    }
  }
}

/** A line with dark borders, to be seen on any map. */
function outline(radius: number, color: string): Graphics {
  return new Graphics()
    .circle(0, 0, radius)
    .stroke({ width: 8, color: INK })
    .circle(0, 0, radius)
    .stroke({ width: 5, color });
}

/** On the upper right border of a token. */
function crossedEye(): Graphics {
  const size = 17;
  const eye = new Graphics()
    .circle(0, 0, size)
    .fill({ color: INK })
    .circle(0, 0, size)
    .stroke({ width: 2.5, color: UNSEEN })
    .moveTo(-11, 0)
    .quadraticCurveTo(0, -12, 11, 0)
    .quadraticCurveTo(0, 12, -11, 0)
    .stroke({ width: 2.5, color: UNSEEN })
    .circle(0, 0, 3)
    .fill({ color: UNSEEN })
    .moveTo(-9, 10)
    .lineTo(9, -10)
    .stroke({ width: 3.5, color: UNSEEN });
  eye.position.set(RADIUS * Math.SQRT1_2, -RADIUS * Math.SQRT1_2);
  return eye;
}

function dashedCircle(radius: number, dashes: number): Graphics {
  const graphics = new Graphics();
  const step = (2 * Math.PI) / dashes;
  for (let i = 0; i < dashes; i++) {
    const start = i * step;
    graphics
      .moveTo(radius * Math.cos(start), radius * Math.sin(start))
      .arc(0, 0, radius, start, start + step / 2);
  }
  return graphics.stroke({ width: 6, color: INK });
}
