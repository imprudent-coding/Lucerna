/** Radii of the default torch, in squares. `dim` is added to `bright`. */
export const DEFAULT_TORCH = { bright: 4, dim: 4 } as const;

export * from "./daylight.ts";
export * from "./geometry.ts";
export * from "./light-work.ts";
export * from "./openings.ts";
export * from "./polygon.ts";
export * from "./vision.ts";
export * from "./grid/find.ts";
export * from "./grid/measure.ts";
export * from "./grid/name.ts";
export * from "./grid/squares.ts";
export * from "./grid/suggest.ts";
