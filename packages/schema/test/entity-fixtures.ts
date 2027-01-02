/** A valid instance of every stored entity, as plain input. */

export const user = { id: "u1", name: "Ada", role: "gm", passwordHash: "hash" };

export const campaign = {
  id: "c1",
  ownerId: "u1",
  name: "The long road",
  gmNotes: "The innkeeper lies.",
  distanceUnit: "metres",
  tips: [
    { id: "t1", scope: "general", text: "Ask questions." },
    { id: "t2", scope: "campaign", text: "Winter is near." },
    { id: "t3", scope: "scene", sceneId: "s1", text: "It smells of smoke." },
  ],
  showWounded: true,
};

const shared = {
  campaignId: "c1",
  gmNotes: "",
  armorClass: 15,
  speed: 6,
  darkvision: 12,
  size: 2,
  initiativeBonus: -1,
  quickCards: [
    {
      id: "q1",
      name: "Second try",
      text: "Roll again.",
      uses: { remaining: 0, max: 2, recovery: "short_rest" },
      link: "https://example.com/second-try?x=1",
    },
    { id: "q2", name: "Shove", text: "" },
  ],
  appearances: [
    { id: "a1", name: "Spring", imageId: "f1" },
    { id: "a2", name: "Winter", imageId: "f2", size: 2 },
  ],
  defaultAppearanceId: "a1",
};

export const character = {
  ...shared,
  id: "k1",
  kind: "character",
  name: "Mira",
  hitPoints: { current: 0, max: 20, temporary: 3 },
  markers: [
    { type: "condition", condition: "unconscious", visibility: "everyone" },
    {
      type: "condition",
      condition: "prone",
      visibility: "everyone",
      roundsLeft: 2,
      turnOf: "k2",
      addedInTurn: true,
    },
    { type: "exhaustion", level: 6, visibility: "gm_only" },
    { type: "down", deathSaves: { successes: 2, failures: 3 }, visibility: "everyone" },
    { type: "concentration", visibility: "gm_only", roundsLeft: 10 },
    { type: "custom", id: "m1", name: "Marked", color: "#aa0000", visibility: "gm_only" },
    { type: "custom", id: "m2", name: "Marked", color: "#aa0000", visibility: "everyone" },
  ],
  activeAppearanceId: "a2",
};

export const monster = {
  ...shared,
  id: "k2",
  kind: "monster",
  templateId: "mt1",
  name: "Guard 1",
  hitPoints: { current: 11, max: 11, temporary: 0 },
  markers: [],
  activeAppearanceId: "a1",
};

export const template = { ...shared, id: "mt1", name: "Guard", maxHitPoints: 11 };

export const token = {
  id: "tk1",
  sceneId: "s1",
  creatureId: "k1",
  position: [105, 105.5],
  size: 1,
  hidden: false,
  controlledBy: [],
};

const placed = { position: [10, 10], duration: { type: "until_removed" } };

export const effects = [
  {
    ...placed,
    id: "e1",
    type: "area",
    shape: { type: "cone", length: 3, direction: 90 },
    color: "#ff8800",
  },
  {
    ...placed,
    id: "e2",
    type: "animation",
    shape: { type: "line", length: 20, width: 1, direction: 0 },
    duration: { type: "instant" },
    source: { type: "built_in", name: "lightning" },
  },
  {
    ...placed,
    id: "e3",
    type: "animation",
    shape: { type: "cube", side: 3 },
    source: { type: "video", fileId: "f9" },
  },
  {
    ...placed,
    id: "e4",
    type: "light",
    shape: { type: "circle", radius: 0 },
    duration: { type: "rounds", roundsLeft: 10 },
    dim: 2,
    color: "#ffffff",
    attachedCreatureId: "k1",
  },
  {
    ...placed,
    id: "e5",
    type: "visibility",
    position: [-50, 10],
    shape: { type: "circle", radius: 4 },
    sight: "blocked",
  },
];

export const scene = {
  id: "s1",
  campaignId: "c1",
  name: "Mill",
  order: 3,
  gmNotes: "A trap under the stairs.",
  image: { fileId: "f3", width: 100, height: 80 },
  grid: { size: 10, offsetX: 0, offsetY: 0 },
  ambientLight: "night",
  walls: [{ id: "w1", points: [[0, 0], [100, 80]] }], // prettier-ignore
  openings: [{ id: "o1", type: "secret_door", from: [0, 0], to: [5, 4], state: "closed" }],
  lights: [{ id: "l1", position: [30, 30], bright: 4, dim: 4, color: "#ffb066" }],
  zones: [{ id: "z1", type: "indoor", polygon: [[0, 0], [50, 0], [50, 40]] }], // prettier-ignore
  effects,
};

export const session = {
  id: "ss1",
  campaignId: "c1",
  sceneId: "s1",
  framing: { x: 10, y: 0, width: 50, height: 40.5 },
  visionMode: "party",
  initiative: [
    { creatureId: "k2", result: 4 },
    { creatureId: "k1", result: 17 },
  ],
  turn: { round: 1, creatureId: "k1" },
  knownCreatureIds: ["k2"],
  preparedSceneId: "s2",
  curtain: { lowered: true, imageId: "f4" },
  playersScreenLanguage: "it",
};

/** 5×2 cells: 10 bits in 2 bytes. */
export const exploration = { sceneId: "s1", cellSize: 20, columns: 5, rows: 2, seen: "/8A=" };
