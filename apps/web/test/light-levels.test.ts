import { expect, test } from "vitest";
import { paleColor } from "../src/rendering/pixi-light-layer.ts";
import { DARKNESS, DIMNESS } from "../src/rendering/pixi-map-light.ts";

const brightness = ([red = 0, green = 0, blue = 0]: readonly number[]) =>
  0.299 * red + 0.587 * green + 0.114 * blue;
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

test.each(["#ff0000", "#00ff00", "#0000ff", "#ff00ff", "#00ffff", "#ffb066", "#000000", "#ffffff"])(
  "bright light is lighter than dim light, and dim light than darkness: %s",
  (color) => {
    const bright = brightness(channels(paleColor(color)));
    const dim = bright * DIMNESS;
    expect(bright).toBeGreaterThan(0.79);
    expect(dim).toBeLessThan(bright - 0.2);
    expect(dim).toBeGreaterThan(brightness(DARKNESS) + 0.08);
  },
);
