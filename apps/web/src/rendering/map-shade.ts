/** What darkness and dim light leave of the image on the GM's map. Any color of a source must keep them in order. */
export const DARKNESS = [0.42, 0.46, 0.58] as const;
export const DIMNESS = 0.7;

/** What darkvision leaves of the image where it is dark, in gray. */
const DARKVISION = 0.6;
/** What the rest of the party sees, beside the active character. */
const PARTY = 0.5;
/** Places explored that nobody sees now: almost without color, and cold. */
const EXPLORED = [0.18, 0.24, 0.37] as const;
const EXPLORED_COLOR = 0.25;
/** Explored places of a dark map still have to be told from black. */
const EXPLORED_FLOOR = 0.15;

/** How a view is written in its channel of the texture of the sight: a little less than half is sight alone. */
export const SIGHT_LEVEL = 127 / 255;

/**
 * GLSL that says how a place of the map looks. A place is `vScreen`, from 0 to 1 on the canvas. The tiles of the
 * image and the grid both use it, so neither is ever drawn without it. A texture that the browser emptied
 * shows nothing: every channel has to say that something can be seen.
 */
export const SHADE = `
uniform sampler2D uLight;
uniform sampler2D uSight;
uniform sampler2D uCells;
uniform float uIsLit;
uniform float uHasFog;
uniform vec2 uCellScale;
uniform vec2 uCellOffset;
const vec3 DARK = vec3(${DARKNESS.join()});
const float DIM = ${DIMNESS};
const vec3 EXPLORED = vec3(${EXPLORED.join()});

float gray(vec3 color) {
  return dot(color, vec3(0.299, 0.587, 0.114));
}

/** What one view sees, from its channel, and how much. Without jumps, as the borders of the textures are smooth. */
vec4 see(vec3 image, vec4 light, float view) {
  float sight = min(view / ${SIGHT_LEVEL}, 1.0);
  float darkvision = max((view - ${SIGHT_LEVEL}) / ${1 - SIGHT_LEVEL}, 0.0);
  vec3 bright = image * light.rgb / max(light.a, 0.5);
  vec3 plain = bright * mix(DIM, 1.0, max(2.0 * light.a - 1.0, 0.0));
  float dark = max(1.0 - 2.0 * light.a, 0.0);
  vec3 helped = bright + vec3(gray(image) * ${DARKVISION} * dark);
  float unaided = max(sight - darkvision, 0.0);
  return vec4(plain * unaided + helped * darkvision, (1.0 - dark) * unaided + darkvision);
}

/** Explored in x and not covered in y. Cells fade only inwards: nothing appears beyond their borders. */
vec2 cellsAt(vec2 screen) {
  vec2 place = screen * uCellScale + uCellOffset;
  ivec2 size = textureSize(uCells, 0);
  vec2 own = texelFetch(uCells, clamp(ivec2(floor(place)), ivec2(0), size - 1), 0).rg;
  return own * smoothstep(0.5, 1.0, texture(uCells, place / vec2(size)).rg);
}

vec3 shade(vec3 image, vec2 screen) {
  vec4 light = uIsLit > 0.5 ? texture(uLight, screen) : vec4(1.0);
  if (uHasFog < 0.5) {
    return image * DARK * max(1.0 - 2.0 * light.a, 0.0) + see(image, light, ${SIGHT_LEVEL}).rgb;
  }
  vec2 views = texture(uSight, screen).rg;
  vec2 cells = cellsAt(screen);
  vec4 seen = max(see(image, light, views.r), see(image, light, views.g) * vec4(vec3(${PARTY}), 1.0));
  vec3 explored = mix(mix(vec3(gray(image)), image, ${EXPLORED_COLOR}), vec3(1.0), ${EXPLORED_FLOOR}) * EXPLORED * cells.x;
  return (seen.rgb + explored * (1.0 - seen.a)) * cells.y;
}`;
