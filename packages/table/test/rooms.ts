import { tableStateSchema, type PlayersView, type TableState } from "@lucerna/schema";
import { playersView } from "../src/index.ts";
import { Game } from "./fixtures.ts";

// Two rooms of 4 x 6 squares, by day, with a wall between them at x = 400. Ann is in the left one, and
// Bob in the right one with an orc. In the wall there is a closed door, between 200 and 300. Without Vitest, as
// the tests of the server use it too.

/** The center of a square. */
export const at = (column: number, row: number): [number, number] => [
  column * 100 + 50,
  row * 100 + 50,
];
/** Where nobody in the other room looks through the door, even if it is open. */
export const PLACES = { ann: at(1, 2), bob: at(6, 2), orc: at(5, 4), rat: at(7, 0) };
type Name = keyof typeof PLACES;

interface Options {
  opening?: object;
  names?: readonly Name[];
  ambientLight?: string;
  visionMode?: string;
  lights?: object[];
}

export function roomsState({
  opening = { type: "door", state: "closed" },
  names = ["ann", "bob", "orc", "rat"],
  ambientLight = "day",
  visionMode = "party",
  lights = [],
}: Options = {}): TableState {
  const creature = (id: string) => ({
    ...{ id, campaignId: "c1", name: `The ${id}`, gmNotes: "SECRET", armorClass: 12, speed: 6 },
    kind: id === "ann" || id === "bob" ? "character" : "monster",
    appearances: [{ id: "a", name: "SECRET", imageId: `look-${["ann", "bob", "orc"].indexOf(id) + 1}` }], // prettier-ignore
    defaultAppearanceId: "a",
    activeAppearanceId: "a",
    hitPoints: { current: 9, max: 9 },
  });
  const image = { fileId: "map-double", width: 800, height: 600 };
  const state = tableStateSchema.parse({
    campaign: { id: "c1", ownerId: "u1", name: "SECRET", distanceUnit: "feet", showWounded: true },
    otherGeneralTips: [],
    session: {
      ...{ id: "ss1", campaignId: "c1", sceneId: "s1", visionMode },
      ...{ curtain: { lowered: false }, playersScreenLanguage: "en" },
    },
    scenes: [
      {
        ...{ id: "s1", campaignId: "c1", name: "SECRET", image, ambientLight, lights },
        grid: { size: 100, offsetX: 0, offsetY: 0 },
        walls: [{ id: "w", points: [[400, 0], [400, 600]] }], // prettier-ignore
        openings: [{ id: "o", from: [400, 200], to: [400, 300], ...opening }],
        zones: [],
      },
      {
        ...{
          id: "s2",
          campaignId: "c1",
          name: "SECRET",
          image: { ...image, fileId: "map-2" },
          ambientLight,
        },
        grid: { size: 100, offsetX: 0, offsetY: 0 },
      },
    ],
    creatures: names.map(creature),
    tokens: names.map((id) => ({
      ...{ id: `t-${id}`, sceneId: "s1", creatureId: id, position: PLACES[id], size: 1 },
      hidden: false,
    })),
    monsterTemplates: [],
    explorations: [],
  });
  return { ...state, scene: state.scenes[0] };
}

type Table = Extract<PlayersView, { stage: "table" }>;

/** A game in the rooms, with what the players see of it. */
export class Rooms extends Game {
  constructor(options?: Options) {
    super(roomsState(options));
    // What the first command of any kind would save.
    this.run("set_players_screen_language", { language: "it" });
  }

  get view(): Table {
    const view = playersView(this.state);
    if (view.stage !== "table") throw new Error(`Unexpected stage: ${view.stage}`);
    return view;
  }

  /** The creatures with a token. */
  get seen(): string[] {
    return this.view.scene?.tokens.map(({ creatureId }) => creatureId) ?? [];
  }

  move(creatureId: string, position: readonly [number, number]): void {
    this.run("move_token", { tokenId: `t-${creatureId}`, position });
  }

  fight(...creatureIds: string[]): void {
    const combatants = creatureIds.map((creatureId, index) => ({ creatureId, result: 30 - index }));
    this.run("add_combatants", { combatants });
    this.run("start_combat");
  }

  condition(creatureId: string, condition: string, visibility = "gm_only"): void {
    const marker = { type: "condition", condition, visibility };
    this.run("add_marker", { creatureIds: [creatureId], marker });
  }

  /** Whether a place is in a mask of the exploration of the scene. */
  has(mask: "seen" | "covered" | "revealed", [x, y]: readonly [number, number]): boolean {
    const { exploration } = this.state;
    const text = exploration?.[mask];
    if (!exploration || text === undefined) return false;
    const { cellSize, columns } = exploration;
    const index = Math.floor(y / cellSize) * columns + Math.floor(x / cellSize);
    const byte = atob(text).charCodeAt(index >> 3);
    return (byte & (0x80 >> (index & 7))) !== 0;
  }
}
