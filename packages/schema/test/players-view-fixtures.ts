import { gameStateSchema, type GameState } from "../src/index.ts";

/** In every text that the players must not receive. */
export const CANARY = "CANARY";

/** Every number that the players must not receive. None is part of a public one. */
export const PRIVATE_NUMBERS = [
  97, 98, 901.25, 902.25, 903.25, 911, 912, 913, 914, 921, 922, 931, 932, 941, 942, 943, 951, 952,
  953, 954, 961, 962, 963, 981, 982, 983, 984, 985, 986, 0.991, 0.992, 0.993, 0.994, 0.995, 0.996,
];

let count = 0;
/** A different text each time, valid as an id too. */
const secret = (what: string) => `${CANARY}-${what}-${++count}`;

const quickCard = (uses: number) => ({
  id: secret("card"),
  name: secret("card-name"),
  text: secret("card-text"),
  uses: { remaining: uses, max: uses, recovery: "long_rest" },
  link: `https://example.com/${secret("card-link")}`,
});

/** Two appearances, where only the image and the size of the second are public. */
const appearances = (imageId: string, size?: number) => {
  const active = secret("active-appearance");
  return {
    appearances: [
      { id: secret("appearance"), name: secret("look"), imageId: secret("image"), size: 97 },
      { id: active, name: secret("active-look"), imageId, size },
    ],
    defaultAppearanceId: active,
    activeAppearanceId: active,
  };
};

const gmMarkers = () => [
  { type: "condition", condition: "charmed", visibility: "gm_only", roundsLeft: 981 },
  { type: "concentration", visibility: "gm_only", roundsLeft: 982 },
  {
    type: "custom",
    id: secret("marker"),
    name: secret("marker-name"),
    color: "#c0ffee",
    visibility: "gm_only",
  },
];

/** A creature that the players must not know about, private in every field. */
const hiddenMonster = (id: string) => ({
  id,
  campaignId: secret("campaign"),
  kind: "monster",
  templateId: secret("template"),
  name: secret("name"),
  gmNotes: secret("notes"),
  armorClass: 98,
  speed: 902.25,
  darkvision: 903.25,
  initiativeBonus: 913,
  quickCards: [quickCard(914)],
  hitPoints: { current: 921, max: 922, temporary: 931 },
  markers: [{ type: "custom", id: secret("m"), name: secret("m"), color: "#c0ffee", visibility: "everyone" }], // prettier-ignore
  ...appearances(secret("hidden-image"), 98),
});

const hiddenId = secret("hidden");
const unplacedId = secret("unplaced");

const placed = { shape: { type: "circle", radius: 2 }, duration: { type: "rounds", roundsLeft: 983 } }; // prettier-ignore

/**
 * A scene at night with a visible character and monster, a hidden monster whose turn it is, a
 * monster without a token, a token on another scene, and a secret door on a wall and one in a gap.
 */
const input = {
  campaign: {
    id: secret("campaign"),
    ownerId: secret("owner"),
    name: secret("campaign-name"),
    gmNotes: secret("campaign-notes"),
    distanceUnit: "metres",
    tips: [
      { id: secret("tip"), scope: "campaign", text: secret("tip-text") },
      { id: secret("tip"), scope: "scene", sceneId: "s1", text: secret("tip-text") },
    ],
    showWounded: true,
  },
  otherGeneralTips: [{ id: secret("tip"), scope: "general", text: secret("tip-text") }],
  session: {
    id: secret("session"),
    campaignId: secret("campaign"),
    sceneId: "s1",
    framing: { x: 10, y: 20, width: 200, height: 150 },
    visionMode: "party",
    initiative: [
      { creatureId: hiddenId, result: 941 },
      { creatureId: "hero", result: 942 },
      { creatureId: unplacedId, result: 943 },
      { creatureId: "guard", result: 961 },
    ],
    turn: { round: 951, creatureId: hiddenId },
    // The GM can hide a monster that the players have seen.
    knownCreatureIds: ["guard", hiddenId, unplacedId],
    curtain: { lowered: false, imageId: secret("curtain") },
    playersScreenLanguage: "it",
  },
  scene: {
    id: "s1",
    campaignId: secret("campaign"),
    name: secret("scene-name"),
    order: 986,
    gmNotes: secret("scene-notes"),
    image: { fileId: "map", width: 400, height: 300 },
    grid: { size: 50, offsetX: 1, offsetY: 2 },
    ambientLight: "night",
    walls: [
      { id: secret("wall"), points: [[0, 100], [400, 100]], note: secret("note"), confidence: 0.991 }, // prettier-ignore
      { id: secret("wall"), points: [[0, 200], [100, 200]] }, // prettier-ignore
      { id: secret("wall"), points: [[150, 200], [400, 200]] }, // prettier-ignore
    ],
    openings: [
      { id: secret("secret-door"), type: "secret_door", from: [200, 100], to: [233, 100], state: "closed", note: secret("note"), confidence: 0.992 }, // prettier-ignore
      { id: secret("door"), type: "door", from: [20, 100], to: [60, 100], state: "open", note: secret("note"), confidence: 0.993 }, // prettier-ignore
      { id: secret("secret-door"), type: "secret_door", from: [100, 200], to: [150, 200], state: "closed" }, // prettier-ignore
      { id: secret("window"), type: "window", from: [300, 200], to: [340, 200], note: secret("note"), confidence: 0.994 }, // prettier-ignore
    ],
    lights: [
      { id: secret("light"), position: [30, 30], bright: 4, dim: 5, color: "#ffb066", note: secret("note"), confidence: 0.995 }, // prettier-ignore
    ],
    zones: [
      { id: secret("zone"), type: "indoor", polygon: [[0, 0], [80, 0], [80, 70]], note: secret("note"), confidence: 0.996 }, // prettier-ignore
    ],
    effects: [
      { ...placed, id: "e1", type: "area", position: [70, 70], color: "#ff8800" },
      { ...placed, id: "e2", type: "light", position: [70, 70], dim: 1, color: "#ffffff", attachedCreatureId: "hero" }, // prettier-ignore
      { ...placed, id: secret("effect"), type: "visibility", position: [71, 962], sight: "dark", attachedCreatureId: hiddenId }, // prettier-ignore
      { ...placed, id: secret("effect"), type: "animation", position: [71, 963], source: { type: "video", fileId: secret("video") }, attachedCreatureId: unplacedId }, // prettier-ignore
    ],
  },
  tokens: [
    { id: secret("token"), sceneId: "s1", creatureId: hiddenId, position: [952, 953], size: 97, hidden: true, controlledBy: [secret("user")] }, // prettier-ignore
    { id: "t-hero", sceneId: "s1", creatureId: "hero", position: [110, 120], size: 97, hidden: false, controlledBy: [secret("user")] }, // prettier-ignore
    { id: "t-guard", sceneId: "s1", creatureId: "guard", position: [130, 140], size: 1, hidden: false, controlledBy: [secret("user")] }, // prettier-ignore
    { id: secret("token"), sceneId: secret("other-scene"), creatureId: "guard", position: [954, 953], size: 97, hidden: false }, // prettier-ignore
  ],
  creatures: [
    hiddenMonster(hiddenId),
    {
      id: "hero",
      campaignId: secret("campaign"),
      kind: "character",
      name: "Mira",
      gmNotes: secret("notes"),
      armorClass: 98,
      speed: 901.25,
      darkvision: 12,
      initiativeBonus: 911,
      quickCards: [quickCard(912)],
      hitPoints: { current: 0, max: 922, temporary: 932 },
      markers: [
        ...gmMarkers(),
        { type: "condition", condition: "prone", visibility: "everyone", roundsLeft: 984 },
        { type: "down", deathSaves: { successes: 2, failures: 1 }, visibility: "everyone" },
      ],
      ...appearances("hero-image", 2),
    },
    hiddenMonster(unplacedId),
    {
      ...hiddenMonster("guard"),
      name: "Guard 1",
      markers: [
        ...gmMarkers(),
        { type: "exhaustion", level: 3, visibility: "everyone", roundsLeft: 985 },
        { type: "custom", id: secret("marker"), name: "Marked", color: "#aa0000", visibility: "everyone" }, // prettier-ignore
      ],
      ...appearances("guard-image"),
    },
  ],
  exploration: { sceneId: "s1", cellSize: 80, columns: 5, rows: 2, seen: "/8A=" },
};

/** A new copy each time, so that a test can change it. */
export function richState(): GameState {
  return gameStateSchema.parse(structuredClone(input));
}
