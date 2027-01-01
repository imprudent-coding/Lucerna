import type { Point } from "../geometry.ts";

/** The `vtt-scene` file, version 1, as far as the generator uses it. */
export interface GeneratedScene {
  format: "vtt-scene";
  version: 1;
  image: { width: number; height: number };
  grid: { size: number; offsetX: number; offsetY: number };
  walls: GeneratedWall[];
  openings: GeneratedOpening[];
  lights: GeneratedLight[];
  zones: { id: string; type: "indoor"; polygon: Point[] }[];
}

export interface GeneratedWall {
  id: string;
  points: Point[];
  confidence: number;
}

export type GeneratedOpening = { id: string; from: Point; to: Point; confidence: number } & (
  | { type: "door"; state: "open" | "closed" }
  | { type: "secret_door"; state: "closed" }
  | { type: "window" }
);

export interface GeneratedLight {
  id: string;
  position: Point;
  bright: number;
  dim: number;
  color: string;
  confidence: number;
}
