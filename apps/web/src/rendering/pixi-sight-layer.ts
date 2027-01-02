import { Container } from "pixi.js";
import { toTriangles } from "./fans.ts";
import { SIGHT_LEVEL } from "./map-shade.ts";
import type { FogView } from "./map-view.ts";
import { PixiTriangles } from "./pixi-light-layer.ts";

/**
 * What the texture of the sight holds, in the coordinates of the map: the views at full intensity in red, and the
 * dimmed ones in green. Only the views that are not the same objects as last time are passed to WebGL again.
 */
export class PixiSightLayer {
  readonly container = new Container();
  #views: ReadonlyMap<FogView, readonly PixiTriangles[]> = new Map();

  set(views: readonly FogView[]): void {
    const gone = new Map(this.#views);
    for (const view of views) gone.delete(view);
    const last = this.#views;
    this.#views = new Map(views.map((view) => [view, last.get(view) ?? this.#add(view)]));
    for (const parts of gone.values()) for (const part of parts) part.destroy();
  }

  destroy(): void {
    this.set([]);
    this.container.destroy();
  }

  /** Keeping the maximum of each channel joins the views, in any order. */
  #add({ sight, darkvision, isDimmed }: FogView): PixiTriangles[] {
    return (
      [
        [SIGHT_LEVEL, sight],
        [1, darkvision],
      ] as const
    ).map(([level, area]) => {
      const byte = Math.round(level * 255);
      const part = new PixiTriangles(`rgb(${isDimmed ? [0, byte, 0].join() : [byte, 0, 0].join()})`, 1, "max"); // prettier-ignore
      part.set(toTriangles([area]));
      this.container.addChild(part.mesh);
      return part;
    });
  }
}
