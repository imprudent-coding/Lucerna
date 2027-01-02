import { generateMap } from "@lucerna/engine/mapgen";
import { tableStateSchema, type VttScene } from "@lucerna/schema";
import { snapToken } from "../rendering/squares.ts";
import type { MemoryData } from "./memory-backend.ts";

const CAMPAIGN = "sample";
const SCENE = "sample-scene";
const IMAGE = "sample-map";

export const SAMPLE_PLAYERS_KEY = "sample-key";

const CREATURES = [
  { id: "mira", name: "Mira", kind: "character", size: 1, hidden: false },
  { id: "tobin", name: "Tobin", kind: "character", size: 1, hidden: false },
  { id: "guard-1", name: "Guard 1", kind: "monster", size: 1, hidden: false },
  { id: "ogre", name: "Ogre", kind: "monster", size: 2, hidden: false },
  { id: "shade", name: "Shade", kind: "monster", size: 1, hidden: true },
] as const;

/** A campaign on a generated map, with its administrator logged in. */
export async function createSampleData(
  drawMap: (scene: VttScene) => Promise<Blob>,
): Promise<MemoryData> {
  const { scene: map, characters } = generateMap({ seed: 1 });
  const { image, grid, walls, openings, lights, zones } = map;
  const scene = {
    id: SCENE,
    campaignId: CAMPAIGN,
    name: "The old house",
    image: { fileId: IMAGE, ...image },
    grid,
    ambientLight: "day",
    walls,
    openings,
    lights,
    zones,
  };
  const state = tableStateSchema.parse({
    campaign: {
      id: CAMPAIGN,
      ownerId: "gm",
      name: "The sunken road",
      distanceUnit: "metres",
    },
    otherGeneralTips: [],
    session: {
      id: "sample-session",
      campaignId: CAMPAIGN,
      sceneId: SCENE,
      curtain: { lowered: false },
      playersScreenLanguage: "en",
    },
    scene,
    scenes: [scene],
    creatures: CREATURES.map(({ id, name, kind, size }) => ({
      id,
      campaignId: CAMPAIGN,
      kind,
      name,
      armorClass: 13,
      speed: 6,
      size,
      hitPoints: { current: 11, max: 11 },
      // There is no such image: the token shows the initials.
      appearances: [{ id: "usual", name, imageId: `${id}-image` }],
      defaultAppearanceId: "usual",
      activeAppearanceId: "usual",
    })),
    tokens: CREATURES.map(({ id, size, hidden }, index) => ({
      id: `${id}-token`,
      sceneId: SCENE,
      creatureId: id,
      position: snapToken(characters[index] ?? [0, 0], size, image, grid),
      size,
      hidden,
    })),
    monsterTemplates: [],
    explorations: [],
  });
  return {
    setupCode: "sample-setup-code",
    users: [
      {
        id: "gm",
        name: "admin",
        role: "administrator",
        disabled: false,
        password: "sample-password",
      },
    ],
    // `scene` is one of `scenes`, as `applyCommand` keeps it.
    tables: [{ ...state, scene: state.scenes[0] }],
    images: new Map([[IMAGE, { ...image, source: await drawMap(map) }]]),
    playersKeys: new Map([[SAMPLE_PLAYERS_KEY, CAMPAIGN]]),
    currentUserId: "gm",
  };
}
