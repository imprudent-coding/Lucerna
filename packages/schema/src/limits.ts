/**
 * Upper bounds for untrusted input. They are far above any real map and only keep a hostile file
 * from exhausting the server or the browser.
 */

/** Longest side of a map image, in pixels. */
export const MAX_IMAGE_SIDE = 65_536;
/** Largest absolute value of a coordinate or a grid offset, in pixels. */
export const MAX_COORDINATE = MAX_IMAGE_SIDE;
/** Smallest side of a grid square, in pixels. */
export const MIN_GRID_SIZE = 1;
/** Largest bright or dim radius, in squares. */
export const MAX_LIGHT_RADIUS = 1_000;

export const MAX_WALLS = 5_000;
export const MAX_OPENINGS = 1_000;
export const MAX_LIGHTS = 1_000;
export const MAX_ZONES = 1_000;
/** Points in one wall or one zone. */
export const MAX_POINTS = 5_000;
/** Points of all the walls and zones of a scene together. */
export const MAX_TOTAL_POINTS = 50_000;

export const MAX_ID_LENGTH = 100;
export const MAX_NOTE_LENGTH = 2_000;
