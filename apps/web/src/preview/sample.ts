import { generateMap } from "@lucerna/engine/mapgen";
import type { Point } from "@lucerna/engine";
import type { VttScene } from "@lucerna/schema";
import { snapToken } from "../rendering/squares.ts";

const SEED = 1;

const TOKENS = [
  { id: "fighter", size: 1, color: "#e9b45c" },
  { id: "wizard", size: 1, color: "#6fb7e9" },
  { id: "cleric", size: 1, color: "#8fce7a" },
  { id: "rogue", size: 1, color: "#c3a2f2" },
  { id: "ogre", size: 2, color: "#ef8fa9" },
] as const;

export type SampleToken = (typeof TOKENS)[number] & { readonly position: Point };

export function createSample(): { scene: VttScene; tokens: SampleToken[] } {
  const { scene, characters } = generateMap({ seed: SEED });
  const tokens = TOKENS.map((token, i) => {
    const position = characters[i];
    if (!position) throw new Error(`The map has no place for the token ${token.id}`);
    return { ...token, position: snapToken(position, token.size, scene.image, scene.grid) };
  });
  return { scene, tokens };
}
