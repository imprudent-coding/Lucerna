import type { LightLevel, Point, Segment } from "@lucerna/engine";

/**
 * A polygon that can be seen whole from its center, as every area of the vision engine. All
 * positions are in pixels of the map image. An empty polygon covers nothing.
 */
export interface Area {
  readonly center: Point;
  readonly polygon: readonly Point[];
}

/** What stays the same on the map while it is played on. */
export interface MapDrawing {
  readonly width: number;
  readonly height: number;
  readonly gridSize: number;
  /** Outlines of the indoor zones, where the ambient light does not apply. */
  readonly indoor: readonly (readonly Point[])[];
  readonly walls: readonly Segment[];
  readonly secretDoors: readonly Segment[];
  readonly windows: readonly Segment[];
  readonly lights: readonly { readonly position: Point; readonly color: string }[];
}

export interface DoorDrawing {
  readonly segment: Segment;
  readonly isOpen: boolean;
}

/** The light on the whole map. Where areas overlap, the brightest wins. */
export interface LightDrawing {
  readonly outdoors: LightLevel;
  readonly lights: readonly {
    readonly color: string;
    readonly bright: Area;
    /** Up to the end of the dim light, so it includes `bright`. */
    readonly lit: Area;
  }[];
}

/** What is seen: the lit part of `sight`, and all of `darkvision`, in gray where it is dark. */
export interface SightDrawing {
  readonly sight: readonly Area[];
  readonly darkvision: readonly Area[];
}

/** Tokens are drawn whole and above everything, so pass only those that are visible. */
export interface TokenDrawing {
  readonly id: string;
  readonly label: string;
  readonly position: Point;
  readonly radius: number;
  readonly color: string;
  readonly level: LightLevel;
  readonly isGray: boolean;
  readonly isSelected: boolean;
}

/** Draws a map that fills the canvas. Nothing appears until `draw` is called. */
export interface MapRenderer {
  readonly canvas: HTMLCanvasElement;
  /** The size on the page, with the proportions of the map, and the screen pixels for each one. */
  resize(width: number, height: number, pixelRatio: number): void;
  /** Comes before the other parts, which are laid out on it. */
  setMap(map: MapDrawing): void;
  setDoors(doors: readonly DoorDrawing[]): void;
  setLight(light: LightDrawing): void;
  /** `null` shows the whole map, without fog. */
  setSight(sight: SightDrawing | null): void;
  setTokens(tokens: readonly TokenDrawing[]): void;
  draw(): void;
  /** Frees the memory and removes the canvas. The renderer cannot be used any more. */
  dispose(): void;
}

/** Loads the graphics library too, which the other pages do not need. */
export async function createMapRenderer(): Promise<MapRenderer> {
  const { PixiMapRenderer } = await import("./pixi-map-renderer.ts");
  return PixiMapRenderer.create();
}
