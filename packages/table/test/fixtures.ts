import {
  parseCommand,
  tableStateSchema,
  type Changes,
  type Command,
  type CommandType,
  type TableState,
  type UndoStep,
} from "@lucerna/schema";
import { applyCommand, type ApplyResult, type CommandContext } from "../src/index.ts";

/** In every text that must never reach the players, whatever the GM does. */
export const SECRET = "SECRET";

/** The uploaded images, all of the sizes that the tests need. */
export const IMAGES: Record<string, { width: number; height: number }> = {
  "map-1": { width: 400, height: 300 },
  "map-2": { width: 400, height: 300 },
  "map-double": { width: 800, height: 600 },
  "map-wide": { width: 900, height: 300 },
  "map-tiny": { width: 4, height: 3 },
  "look-1": { width: 50, height: 50 },
  "look-2": { width: 50, height: 50 },
  "look-3": { width: 50, height: 50 },
  curtain: { width: 90, height: 60 },
};

/** Ids in sequence: `new-1`, `new-2` and so on. */
export function makeContext(): CommandContext {
  let count = 0;
  return {
    newId: () => `new-${++count}`,
    findImage: (id) => (Object.hasOwn(IMAGES, id) ? IMAGES[id] : undefined),
    history: { revision: 0, readLast: () => [] },
  };
}

const looks = (...images: string[]) => ({
  appearances: images.map((imageId, index) => ({
    id: `a${index + 1}`,
    name: `${SECRET} look ${index}`,
    imageId,
  })),
  defaultAppearanceId: "a1",
});

const written = {
  campaignId: "c1",
  gmNotes: `${SECRET} notes`,
  armorClass: 15,
  speed: 6,
  darkvision: 12,
  quickCards: [{ id: "q1", name: `${SECRET} card`, text: `${SECRET} text` }],
};

const creature = {
  ...written,
  ...looks("look-1", "look-2"),
  hitPoints: { current: 7, max: 10, temporary: 2 },
  markers: [
    { type: "custom", id: "m1", name: `${SECRET} marker`, color: "#aa0000", visibility: "gm_only" },
  ],
  activeAppearanceId: "a2",
};

const scene = (id: string, order: number, fileId: string) => ({
  id,
  campaignId: "c1",
  name: `${SECRET} ${id}`,
  order,
  gmNotes: `${SECRET} notes`,
  image: { fileId, ...IMAGES[fileId] },
  grid: { size: 50, offsetX: 10, offsetY: 20 },
  ambientLight: "night",
});

const effect = (id: string, attachedCreatureId?: string) => ({
  id,
  type: "area",
  position: [100, 60],
  shape: { type: "circle", radius: 2 },
  duration: { type: "until_removed" },
  color: "#ff8800",
  ...(attachedCreatureId && { attachedCreatureId }),
});

const token = (id: string, sceneId: string, creatureId: string, hidden: boolean) => ({
  id,
  sceneId,
  creatureId,
  position: [100, 150],
  size: 1,
  hidden,
});

/**
 * Scene `s1` is shown, with a hero, a visible guard and a hidden boss whose turn is the last. `s2` is
 * bare, and `s3` is being prepared.
 */
const input = {
  campaign: {
    id: "c1",
    ownerId: "u1",
    name: `${SECRET} campaign`,
    gmNotes: `${SECRET} notes`,
    distanceUnit: "metres",
    tips: [
      { id: "t1", scope: "campaign", text: "Winter is near." },
      { id: "t2", scope: "scene", sceneId: "s1", text: "It smells of smoke." },
      { id: "t3", scope: "scene", sceneId: "s3", text: "It is cold." },
    ],
  },
  otherGeneralTips: [],
  session: {
    id: "ss1",
    campaignId: "c1",
    sceneId: "s1",
    framing: { x: 100, y: 50, width: 200, height: 100 },
    initiative: [
      { creatureId: "hero", result: 20 },
      { creatureId: "guard", result: 12 },
      { creatureId: "boss", result: 3 },
    ],
    turn: { round: 2, creatureId: "boss" },
    // The hero sees it.
    knownCreatureIds: ["guard"],
    curtain: { lowered: false, imageId: "curtain" },
    playersScreenLanguage: "en",
  },
  scenes: [
    {
      ...scene("s1", 0, "map-1"),
      walls: [{ id: `${SECRET} wall`, points: [[0, 100], [400, 100]], note: SECRET }], // prettier-ignore
      openings: [
        { id: "door", type: "door", from: [40, 100], to: [80, 100], state: "closed" },
        { id: `${SECRET} door`, type: "secret_door", from: [200, 100], to: [240, 100], state: "closed", note: SECRET }, // prettier-ignore
        { id: "window", type: "window", from: [300, 100], to: [340, 100] },
      ],
      lights: [{ id: "light", position: [30, 30], bright: 4, dim: 4 }],
      zones: [{ id: "zone", type: "indoor", polygon: [[0, 0], [400, 0], [400, 100]] }], // prettier-ignore
      effects: [effect("e1"), effect("e2", "boss"), effect("e3", "hero")],
    },
    scene("s2", 1, "map-2"),
    { ...scene("s3", 2, "map-double"), effects: [effect("e4", "boss")] },
  ],
  tokens: [
    token("t-hero", "s1", "hero", false),
    token("t-guard", "s1", "guard", false),
    token("t-boss", "s1", "boss", true),
    token("t-boss-3", "s3", "boss", false),
    token("t-hero-2", "s2", "hero", false),
  ],
  creatures: [
    { ...creature, id: "hero", kind: "character", name: "Mira" },
    { ...creature, id: "guard", kind: "monster", templateId: "mt1", name: "Guard 1" },
    { ...creature, id: "boss", kind: "monster", name: "Strahd" },
  ],
  monsterTemplates: [
    { ...written, ...looks("look-1", "look-3"), id: "mt1", name: "Guard", maxHitPoints: 11 },
  ],
  explorations: [
    { sceneId: "s1", cellSize: 80, columns: 5, rows: 2, seen: "/8A=" },
    { sceneId: "s3", cellSize: 80, columns: 5, rows: 2, seen: "/8A=" },
  ],
};

export function tableState(): TableState {
  const copy = structuredClone(input);
  const state = tableStateSchema.parse({
    ...copy,
    scene: copy.scenes[0],
    exploration: copy.explorations[0],
  });
  return { ...state, scene: state.scenes[0], exploration: state.explorations[0] };
}

export function makeCommand(type: CommandType, fields: object = {}): Command {
  const result = parseCommand({ type, requestId: "r1", ...fields });
  if (!result.ok) throw new Error(`Bad command: ${JSON.stringify(result.error)}`);
  return result.command;
}

interface Applied {
  state: TableState;
  changes: Changes;
  createdIds: string[];
}

/** Applies a command that must be accepted. */
export function apply(state: TableState, type: CommandType, fields: object = {}): Applied {
  const result = applyCommand(state, makeCommand(type, fields), makeContext());
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result.error)}`);
  return result;
}

/** The error of a command that must be refused. */
export function refuse(state: TableState, type: CommandType, fields: object = {}): unknown {
  const result = applyCommand(state, makeCommand(type, fields), makeContext());
  if (result.ok) throw new Error("The command was accepted");
  return result.error;
}

/** A table that goes on, with its history as the server keeps it. */
export class Game {
  state: TableState;
  revision = 0;
  steps: UndoStep[] = [];
  readonly #context = makeContext();

  constructor(state = tableState()) {
    this.state = state;
  }

  try(command: Command): ApplyResult {
    const readLast = (count: number) => this.steps.slice(-count).reverse();
    const history = { revision: this.revision, readLast };
    const result = applyCommand(this.state, command, { ...this.#context, history });
    if (!result.ok || result.state === this.state) return result;
    const { history: change } = result;
    this.state = result.state;
    this.revision++;
    if (change && "added" in change) this.steps.push(change.added);
    if (change && "undoneId" in change) this.steps.pop();
    return result;
  }

  /** Applies a command that must be accepted, and returns what it changed. */
  run(type: CommandType, fields: object = {}): Changes {
    const result = this.try(makeCommand(type, fields));
    if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result.error)}`);
    return result.changes;
  }

  /** The error of a command that must be refused. */
  refuse(type: CommandType, fields: object = {}): unknown {
    const result = this.try(makeCommand(type, fields));
    if (result.ok) throw new Error("The command was accepted");
    return result.error;
  }

  undo(): void {
    this.run("undo", { stepId: this.state.lastStep?.id });
  }

  next(): void {
    this.run("next_turn", { from: this.state.session.turn });
  }
}

export function find<Item extends { id: string }>(items: readonly Item[], id: string): Item {
  const item = items.find((other) => other.id === id);
  if (!item) throw new Error(`No item ${id}`);
  return item;
}
