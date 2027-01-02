/**
 * Upper bounds for untrusted input. They are far above any real map and only keep a hostile file
 * from exhausting the server or the browser.
 */

/** Longest side of a map image, in pixels. */
export const MAX_IMAGE_SIDE = 65_536;
/** What can be uploaded, before the server converts it. 1 MB is 1,000,000 bytes, as for a megapixel. */
export const IMAGE_LIMITS = {
  map: { megabytes: 50, side: 16_384, megapixels: 50 },
  token: { megabytes: 20, side: 16_384, megapixels: 50 },
} as const;
/** No system allows a longer name. */
export const MAX_FILE_NAME_LENGTH = 255;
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

/** Elements that one command changes: all those of a scene. */
export const MAX_EDITED_ELEMENTS = MAX_WALLS + MAX_OPENINGS + MAX_LIGHTS + MAX_ZONES;

export const MAX_ID_LENGTH = 100;
export const MAX_NOTE_LENGTH = 2_000;

export const MAX_NAME_LENGTH = 100;
export const MAX_GM_NOTES_LENGTH = 20_000;
/** Text of a quick card or of a tip. */
export const MAX_TEXT_LENGTH = 2_000;
export const MAX_LINK_LENGTH = 2_000;
export const MAX_PASSWORD_HASH_LENGTH = 500;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 256;
export const MAX_SETUP_CODE_LENGTH = 200;

/** Largest speed, darkvision range or effect size, in squares. */
export const MAX_DISTANCE = MAX_LIGHT_RADIUS;
/** Smallest side of an effect, in squares. */
export const MIN_EFFECT_SIZE = 0.5;
/** Sides of a token, in squares. */
export const MIN_TOKEN_SIZE = 0.25;
export const MAX_TOKEN_SIZE = 100;
/** Largest round number, and longest duration in rounds. */
export const MAX_ROUNDS = 100_000;

export const MAX_HIT_POINTS = 100_000;
export const MAX_ARMOR_CLASS = 100;
/** Largest absolute value of an initiative bonus or result. */
export const MAX_INITIATIVE = 1_000;
export const MAX_EXHAUSTION = 6;
export const MAX_DEATH_SAVES = 3;
export const MAX_USES = 1_000;

export const MAX_TIPS = 1_000;
export const MAX_SCENES = 1_000;
export const MAX_APPEARANCES = 100;
export const MAX_QUICK_CARDS = 200;
/** Custom markers of a creature. The others are limited by their kind, so that the rules can always add theirs. */
export const MAX_MARKERS = 100;
export const MAX_EFFECTS = 500;
export const MAX_CONTROLLERS = 100;
export const MAX_COMBATANTS = 500;
/** Monsters made from a template by one command. */
export const MAX_COPIES = 100;
/** Creatures that one step can change: a round that ends counts down the markers of any of them. */
export const MAX_STEP_CREATURES = 5_000;
/** What `undo` can take back in one campaign: older steps are forgotten. */
export const MAX_UNDO_STEPS = 100;
/** Characters of JSON of all those steps together, as the masks of the fog can be large. The last one always stays. */
export const MAX_UNDO_LENGTH = 5_000_000;
/** Monsters remembered as seen on the scene shown. The others count as never seen. */
export const MAX_KNOWN_CREATURES = 5_000;
/** Points of one stroke of the fog brush: a longer one is sent in parts. */
export const MAX_STROKE_POINTS = 2_000;
/** Smallest radius of the fog brush, in pixels. */
export const MIN_BRUSH_RADIUS = 1;
/** What the players' screen can say: the characters of a message, and how many at once and then each second. */
export const PLAYERS_MESSAGES = { maxLength: 256, burst: 50, perSecond: 5 } as const;
/** Cells of the exploration mask of one scene: 128 KiB, one bit each. */
export const MAX_EXPLORATION_CELLS = 1_048_576;
/** Of the secret in the link of the players' screen. */
export const MAX_PLAYERS_KEY_LENGTH = 200;
