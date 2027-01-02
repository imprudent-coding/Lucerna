import { describe, expect, test } from "vitest";
import {
  decodeMask,
  listWatchers,
  playersServerMessageSchema,
  toPlayersView,
  toPlayersWalls,
  type GameState,
  type Opening,
  type PlayersView,
  type PlayersVision,
  type PlayersWalls,
  type Point,
  type Scene,
} from "../src/index.ts";
import { CANARY, PRIVATE_NUMBERS, richState } from "./players-view-fixtures.ts";

/**
 * The view when the party sees the whole map. Hidden tokens are named too: what the GM hides must stay out
 * whatever the characters see.
 */
const viewOf = (state: GameState, walls?: PlayersWalls) =>
  toPlayersView(state, walls, { tokenIds: new Set(state.tokens.map(({ id }) => id)) });
const messageOf = (state: GameState) => ({ type: "view", view: viewOf(state) });
const serialize = (state: GameState) => JSON.stringify(messageOf(state));

function expectValid(state: GameState): void {
  const message = JSON.parse(serialize(state)) as unknown;
  expect(playersServerMessageSchema.safeParse(message).error).toBeUndefined();
}

function tableOf(state: GameState): Extract<PlayersView, { stage: "table" }> {
  const view = viewOf(state);
  if (view.stage !== "table") throw new Error(`Unexpected stage: ${view.stage}`);
  return view;
}

function sceneOf(state: GameState): Scene {
  if (!state.scene) throw new Error("The state has no scene");
  return state.scene;
}

function find<Item extends { id: string }>(items: Item[], id: string): Item {
  const item = items.find((other) => other.id === id);
  if (!item) throw new Error(`No item ${id}`);
  return item;
}

/** The numbers and the texts of a JSON value, at any depth. */
function leaves(value: unknown): unknown[] {
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(leaves)
    : [value];
}

test("the view has exactly these fields", () => {
  const view = JSON.parse(JSON.stringify(viewOf(richState()))) as unknown;
  expect(view).toEqual({
    stage: "table",
    visionMode: "party",
    language: "it",
    distanceUnit: "metres",
    scene: {
      image: { fileId: "map", width: 400, height: 300 },
      grid: { size: 50, offsetX: 1, offsetY: 2 },
      framing: { x: 10, y: 20, width: 200, height: 150 },
      ambientLight: "night",
      walls: [
        { id: "wall-0", points: [[0, 100], [400, 100]] }, // prettier-ignore
        { id: "wall-1", points: [[0, 200], [400, 200]] }, // prettier-ignore
      ],
      openings: [
        { id: "opening-0", type: "door", from: [20, 100], to: [60, 100], state: "open" },
        { id: "opening-1", type: "window", from: [300, 200], to: [340, 200] },
      ],
      lights: [{ id: "light-0", position: [30, 30], bright: 4, dim: 5, color: "#ffb066" }],
      zones: [{ id: "zone-0", type: "indoor", polygon: [[0, 0], [80, 0], [80, 70]] }], // prettier-ignore
      effects: [
        {
          id: "e1",
          type: "area",
          position: [70, 70],
          shape: { type: "circle", radius: 2 },
          color: "#ff8800",
        },
        {
          id: "e2",
          type: "light",
          position: [70, 70],
          shape: { type: "circle", radius: 2 },
          attachedCreatureId: "hero",
          dim: 1,
          color: "#ffffff",
        },
      ],
      tokens: [
        { id: "t-hero", creatureId: "hero", position: [110, 120], size: 2 },
        { id: "t-guard", creatureId: "guard", position: [130, 140], size: 1 },
      ],
      exploration: { cellSize: 80, columns: 5, rows: 2, explored: "/8A=" },
    },
    creatures: [
      {
        id: "hero",
        kind: "character",
        name: "Mira",
        imageId: "hero-image",
        markers: [{ type: "condition", condition: "prone" }, { type: "down" }],
        sight: { darkvision: 12 },
      },
      {
        id: "guard",
        kind: "monster",
        name: "Guard 1",
        imageId: "guard-image",
        markers: [
          { type: "exhaustion", level: 3 },
          { type: "custom", name: "Marked", color: "#aa0000" },
        ],
        wounded: true,
      },
    ],
    initiative: ["hero", "guard"],
    turn: { creatureId: "guard", round: 950 },
  });
});

describe("canaries", () => {
  function expectNoCanary(state: GameState): void {
    const json = serialize(state);
    expect(json).not.toContain(CANARY);
    expect(json).not.toMatch(/c0ffee|gm_only|secret|hidden|charmed|concentration/i);
    const found = leaves(JSON.parse(json)).filter((leaf) =>
      PRIVATE_NUMBERS.includes(leaf as number),
    );
    expect(found).toEqual([]);
  }

  test("the state contains them all", () => {
    const all = leaves(richState());
    for (const number of PRIVATE_NUMBERS) expect(all, String(number)).toContain(number);
  });

  test("none is in the players' message", () => {
    expectNoCanary(richState());
    expectValid(richState());
  });

  test("none is there without the scene, or with one that is not on the screen", () => {
    const state = richState();
    delete state.scene;
    expectNoCanary(state);
    const other = richState();
    other.session.sceneId = `${CANARY}-next`;
    expectNoCanary(other);
    expect(tableOf(other).scene).toBeUndefined();
    expectValid(other);
  });

  test("none is there while the screen is frozen", () => {
    const state = richState();
    state.session.visionMode = "frozen";
    expectNoCanary(state);
    expect(viewOf(state)).toEqual({
      stage: "frozen",
      visionMode: "frozen",
      language: "it",
      distanceUnit: "metres",
    });
    expectValid(state);
  });

  test("a curtain shows only the illustration and the texts of the tips", () => {
    const state = richState();
    state.campaign.tips = [
      { id: `${CANARY}-1`, scope: "campaign", text: "Winter is near." },
      { id: `${CANARY}-2`, scope: "scene", sceneId: "s1", text: "It smells of smoke." },
      { id: `${CANARY}-3`, scope: "scene", sceneId: `${CANARY}-s2`, text: `${CANARY} text` },
    ];
    state.otherGeneralTips = [{ id: `${CANARY}-4`, scope: "general", text: "Ask questions." }];
    state.session.curtain = { lowered: true, imageId: "illustration" };
    expectNoCanary(state);
    expectValid(state);
    expect(viewOf(state)).toEqual({
      stage: "curtain",
      visionMode: "party",
      language: "it",
      distanceUnit: "metres",
      tips: ["Ask questions.", "Winter is near.", "It smells of smoke."],
      imageId: "illustration",
      preload: ["map"],
    });
  });
});

test("without a framing, the view asks for the whole map", () => {
  const state = richState();
  delete state.session.framing;
  expect(tableOf(state).scene).toMatchObject({ framing: undefined });
  expectValid(state);
});

test("under the curtain, changing scene changes only the image to load", () => {
  const state = richState();
  state.campaign.tips = state.campaign.tips.filter(({ scope }) => scope !== "scene");
  state.session.curtain.lowered = true;
  const before = viewOf(state);
  state.session.sceneId = "s2";
  sceneOf(state).id = "s2";
  sceneOf(state).image.fileId = "another-map";
  state.tokens = [];
  expect(viewOf(state)).toEqual({ ...before, preload: ["another-map"] });
  expectValid(state);
});

describe("the next map", () => {
  const withNext = (prepared?: string) => {
    const state = richState();
    const next: Scene = {
      ...structuredClone(sceneOf(state)),
      id: "next",
      name: `${CANARY}-next`,
      image: { fileId: "next-map", width: 987, height: 988 },
    };
    if (prepared !== undefined) state.session.preparedSceneId = prepared;
    return { ...state, scenes: [sceneOf(state), next] };
  };

  test("is in no view until the GM asks to prepare it, then as a file and nothing else", () => {
    expect(JSON.stringify(viewOf(withNext()))).toBe(JSON.stringify(viewOf(richState())));
    const view = viewOf(withNext("next"));
    expect(view).toEqual({ ...viewOf(richState()), preload: ["next-map"] });
    expect(JSON.stringify(view)).not.toMatch(/CANARY|987|988|"next"/);
    expectValid(withNext("next"));
  });

  test("is beside the one behind the curtain, and is not there twice", () => {
    const state = withNext("next");
    state.session.curtain.lowered = true;
    expect(viewOf(state)).toMatchObject({ stage: "curtain", preload: ["map", "next-map"] });
    state.session.preparedSceneId = "s1";
    expect(viewOf(state)).toMatchObject({ preload: ["map"] });
    state.session.curtain.lowered = false;
    expect(viewOf(state)).toMatchObject({ stage: "table", preload: undefined });
  });

  test("is not in a frozen view, and is nothing if the scene is missing", () => {
    const state = withNext("next");
    state.session.visionMode = "frozen";
    expect(viewOf(state)).not.toHaveProperty("preload");
    state.session.curtain.lowered = true;
    expect(JSON.stringify(viewOf(state))).not.toMatch(/"map"|next-map/);
    expect(viewOf(withNext("gone"))).toMatchObject({ preload: undefined });
  });
});

describe("what each mode allows", () => {
  /** With a second character, and where the guard is in the turn order only if it is known. */
  const withParty = (visionMode: GameState["session"]["visionMode"], turn?: string) => {
    const state = richState();
    const { session, creatures, tokens } = state;
    const bram = structuredClone(find(creatures, "hero"));
    creatures.push({ ...bram, id: "bram", name: "Bram", markers: [], darkvision: 3 });
    tokens.push({ ...find(tokens, "t-hero"), id: "t-bram", creatureId: "bram" });
    session.initiative.push({ creatureId: "bram", result: 1 });
    session.visionMode = visionMode;
    if (turn === undefined) delete session.turn;
    else session.turn = { round: 2, creatureId: turn };
    return state;
  };
  const see = (state: GameState, ...tokenIds: string[]) => {
    const vision: PlayersVision = { tokenIds: new Set(tokenIds) };
    const view = toPlayersView(state, undefined, vision);
    if (view.stage !== "table") throw new Error("Unexpected stage");
    const json: unknown = JSON.parse(JSON.stringify({ type: "view", view }));
    expect(playersServerMessageSchema.safeParse(json).error).toBeUndefined();
    return view;
  };
  const tokensOf = (view: ReturnType<typeof see>) => view.scene?.tokens.map(({ id }) => id);
  const sourcesOf = ({ creatures }: ReturnType<typeof see>) =>
    creatures.filter((creature) => "sight" in creature && creature.sight).map(({ id }) => id);

  test("everything: all that is not hidden, without fog and without who sees", () => {
    const view = see(withParty("everything", "bram"));
    expect(tokensOf(view)).toEqual(["t-hero", "t-guard", "t-bram"]);
    expect(sourcesOf(view)).toEqual([]);
    expect(view).toMatchObject({ highlightedId: undefined, scene: { exploration: undefined } });
  });

  test.each([
    ["party", "bram", ["hero", "bram"], undefined],
    ["active_highlighted", "bram", ["hero", "bram"], "bram"],
    ["active_highlighted", "guard", ["hero", "bram"], undefined],
    ["active_highlighted", undefined, ["hero", "bram"], undefined],
    ["active_only", "bram", ["bram"], undefined],
    ["active_only", "guard", ["hero", "bram"], undefined],
    ["active_only", undefined, ["hero", "bram"], undefined],
  ] as const)("%s, in the turn of %s", (mode, turn, sources, highlightedId) => {
    const state = withParty(mode, turn);
    const view = see(state);
    expect(sourcesOf(view)).toEqual(sources);
    expect(view.highlightedId).toBe(highlightedId);
    // Their own tokens only, as no other is named.
    expect(tokensOf(view)).toEqual(sources.map((id) => `t-${id}`));
    expect(listWatchers(state).creatureIds).toEqual(sources);
  });

  test("the turn of a monster that they do not know leaves the view as it was", () => {
    for (const mode of ["party", "active_only", "active_highlighted"] as const) {
      const before = withParty(mode, "bram");
      const during = withParty(mode, "guard");
      // The guard acts after the other one, and nobody has seen it.
      for (const state of [before, during]) {
        state.session.knownCreatureIds = [];
        state.session.initiative = ["bram", "guard", "hero"].map((creatureId) => ({ creatureId, result: 1 })); // prettier-ignore
      }
      expect(JSON.stringify(see(during))).toBe(JSON.stringify(see(before)));
      expect(JSON.stringify(see(during))).not.toContain("guard");
    }
  });

  test("a monster never seen is nowhere, not even in the order or by its effects", () => {
    const state = withParty("party", "guard");
    state.session.knownCreatureIds = [];
    const effect = find(sceneOf(state).effects, "e2");
    effect.attachedCreatureId = "guard";
    const json = JSON.stringify(see(state));
    expect(json).not.toMatch(/guard|Guard|"e2"|Marked/);
    // No vision at all shows no more.
    expect(JSON.stringify(toPlayersView(state))).toBe(json);
  });

  test("a monster seen before and out of sight keeps its name in the order, and nothing else", () => {
    const state = withParty("party", "guard");
    find(sceneOf(state).effects, "e2").attachedCreatureId = "guard";
    const view = see(state);
    expect(view.initiative).toEqual(["hero", "guard", "bram"]);
    expect(find(view.creatures, "guard")).toEqual({
      id: "guard",
      kind: "monster",
      name: "Guard 1",
      markers: [],
    });
    expect(view.scene?.effects.map(({ id }) => id)).toEqual(["e1"]);
    const seen = see(state, "t-guard");
    expect(tokensOf(seen)).toEqual(["t-hero", "t-guard", "t-bram"]);
    expect(find(seen.creatures, "guard")).toMatchObject({ imageId: "guard-image", wounded: true });
  });

  test("a monster in sight is on the map, and in the order only once it is known", () => {
    const state = withParty("party");
    state.session.knownCreatureIds = [];
    const view = see(state, "t-guard");
    expect(tokensOf(view)).toContain("t-guard");
    expect(view.initiative).toEqual(["hero", "bram"]);
  });

  test("with only the active character, one that is blinded sees nothing but itself", () => {
    const state = withParty("active_only", "bram");
    find(state.creatures, "bram").markers = [
      { type: "condition", condition: "blinded", visibility: "gm_only" },
    ];
    const view = see(state);
    expect(sourcesOf(view)).toEqual([]);
    expect(tokensOf(view)).toEqual(["t-bram"]);
  });

  test("a character that the GM hides does not look, not even in its turn", () => {
    const state = withParty("active_only", "bram");
    find(state.tokens, "t-bram").hidden = true;
    const view = see(state, "t-bram");
    expect(tokensOf(view)).toEqual(["t-hero"]);
    expect(JSON.stringify(view)).not.toMatch(/bram/i);
  });
});

test("the GM's fog comes before what was explored: revealed adds to it, covered takes from it", () => {
  const state = richState();
  // 10 cells: explored 1111100000, revealed 0000011000, covered 1000010000.
  const mask = (bits: string) => Buffer.from([parseInt(bits.slice(0, 8), 2), parseInt(bits.slice(8).padEnd(8, "0"), 2)]).toString("base64"); // prettier-ignore
  state.exploration = {
    sceneId: "s1",
    cellSize: 80,
    columns: 5,
    rows: 2,
    seen: mask("1111100000"),
    revealed: mask("0000011000"),
    covered: mask("1000010000"),
  };
  const exploration = tableOf(state).scene?.exploration;
  expect(exploration).toEqual({
    cellSize: 80,
    columns: 5,
    rows: 2,
    explored: mask("0111101000"),
    covered: mask("1000010000"),
  });
  expect([...decodeMask(exploration?.explored ?? "")]).toEqual([0b01111010, 0]);
  expectValid(state);
  delete state.exploration.covered;
  expect(tableOf(state).scene?.exploration?.explored).toBe(mask("1111111000"));
});

describe("private changes leave the message as it was", () => {
  const changes: [string, (state: GameState) => void][] = [
    ["GM notes", (state) => {
      state.campaign.gmNotes = "x";
      sceneOf(state).gmNotes = "x";
      for (const creature of state.creatures) creature.gmNotes = "x";
    }],
    ["place of the scene in the list", (state) => {
      sceneOf(state).order = 1;
    }],
    ["names of the campaign and of the scene", (state) => {
      state.campaign.name = "x";
      sceneOf(state).name = "x";
    }],
    ["tips", (state) => {
      state.campaign.tips = [];
      state.otherGeneralTips = [];
    }],
    ["the image of the curtain that is not lowered", (state) => {
      state.session.curtain.imageId = "x";
    }],
    ["ids, notes and confidence of the map elements", (state) => {
      const { walls, openings, lights, zones } = sceneOf(state);
      for (const [index, element] of [...walls, ...openings, ...lights, ...zones].entries()) {
        element.id = `secret ${index}`;
        element.note = "x";
        element.confidence = 0.1;
      }
    }],
    ["the hidden token", (state) => {
      const [token] = state.tokens;
      if (token) Object.assign(token, { id: "x", position: [1, 1], size: 3 });
    }],
    ["no hidden token, nor anything about its creature", (state) => {
      const hidden = state.tokens[0]?.creatureId;
      state.tokens.shift();
      state.creatures = state.creatures.filter(({ id }) => id !== hidden);
      const scene = sceneOf(state);
      scene.effects = scene.effects.filter((effect) => effect.attachedCreatureId !== hidden);
    }],
    ["who controls the tokens", (state) => {
      for (const token of state.tokens) token.controlledBy = [];
    }],
    ["tokens on another scene", (state) => {
      state.tokens.pop();
    }],
    ["hit points, while still wounded", (state) => {
      for (const { hitPoints } of state.creatures) {
        hitPoints.max = 500;
        hitPoints.current = Math.min(hitPoints.current, 400);
        hitPoints.temporary = 1;
      }
    }],
    ["armor class, speed, quick cards and initiative bonus", (state) => {
      for (const creature of state.creatures) {
        Object.assign(creature, { armorClass: 1, speed: 1, initiativeBonus: 1, quickCards: [] });
      }
    }],
    ["size of the creatures, as their tokens have it", (state) => {
      for (const creature of state.creatures) creature.size = 7;
    }],
    ["darkvision of the monsters", (state) => {
      for (const creature of state.creatures) {
        if (creature.kind === "monster") creature.darkvision = 1;
      }
    }],
    ["template of the monsters", (state) => {
      for (const creature of state.creatures) {
        if (creature.kind === "monster") delete creature.templateId;
      }
    }],
    ["appearances that are not active", (state) => {
      for (const creature of state.creatures) {
        creature.appearances = creature.appearances.slice(1);
        for (const appearance of creature.appearances) appearance.name = "x";
      }
    }],
    ["markers for the GM only", (state) => {
      for (const creature of state.creatures) {
        creature.markers = creature.markers.filter(({ visibility }) => visibility === "everyone");
      }
    }],
    ["durations and death saves", (state) => {
      for (const { markers } of state.creatures) {
        for (const marker of markers) {
          marker.roundsLeft = 1;
          if (marker.type === "down") marker.deathSaves = { successes: 0, failures: 0 };
        }
      }
      for (const effect of sceneOf(state).effects) effect.duration = { type: "until_removed" };
    }],
    ["initiative results", (state) => {
      for (const combatant of state.session.initiative) combatant.result = null;
    }],
    ["places of the hidden creatures in the turn order", (state) => {
      const { initiative } = state.session;
      state.session.initiative = [2, 0, 1, 3].flatMap((index) => initiative[index] ?? []);
    }],
  ]; // prettier-ignore

  test.each(changes)("%s", (_, change) => {
    const state = richState();
    change(state);
    expect(state).not.toEqual(richState());
    expect(serialize(state)).toBe(serialize(richState()));
  });
});

describe("secret doors", () => {
  type Line = Point[];
  const secretDoor = (from: Point, to: Point): Opening => ({
    id: "secret",
    type: "secret_door",
    from,
    to,
    state: "closed",
  });
  const door: Opening = { id: "d", type: "door", from: [210, 50], to: [240, 50], state: "closed" };
  const window: Opening = { id: "w", type: "window", from: [20, 50], to: [40, 50] };

  const withMap = (lines: Line[], openings: Opening[]) => {
    const state = richState();
    const walls = lines.map((points, index) => ({ id: `w${index}`, points }));
    Object.assign(sceneOf(state), { walls, openings });
    return state;
  };
  const long: Line = [[0, 50], [300, 50]]; // prettier-ignore
  const side: Line = [[10, 50], [10, 250], [90, 250]]; // prettier-ignore
  const left: Line = [[0, 50], [100, 50]]; // prettier-ignore
  const right: Line = [[130, 50], [300, 50]]; // prettier-ignore
  const plain = serialize(withMap([long, side], [window, door]));

  test.each<[string, Line[], Opening]>([
    ["on a wall", [long, side], secretDoor([100, 50], [130, 50])],
    ["beside a wall, within the tolerance", [long, side], secretDoor([100, 51], [130, 49])],
    ["in a gap", [left, right, side], secretDoor([100, 50], [130, 50])],
    ["in a gap, backwards", [side, right, left], secretDoor([130, 50], [100, 50])],
    ["in a gap, not quite touching its sides", [left, side, right], secretDoor([101, 51], [129, 50])], // prettier-ignore
    ["longer than its gap", [left, right, side], secretDoor([80, 50], [150, 50])],
  ])("%s, one looks like a plain wall", (_, lines, secret) => {
    for (const openings of [
      [secret, window, door],
      [window, secret, door],
      [window, door, secret],
    ]) {
      const state = withMap(lines, openings);
      expect(serialize(state)).toBe(plain);
      expectValid(state);
    }
  });

  test("on a slanted wall with fractional coordinates, one looks like a plain wall", () => {
    const at = (t: number): Point => [3.3 + t * 271.7, 7.1 + t * 133.9];
    const whole = serialize(withMap([[at(0), at(1)]], []));
    const gap = withMap([[at(0), at(0.31)], [at(0.47), at(1)]], [secretDoor(at(0.31), at(0.47))]); // prettier-ignore
    expect(serialize(gap)).toBe(whole);
    const onWall = withMap([[at(0), at(1)]], [secretDoor(at(0.31), at(0.47))]);
    expect(serialize(onWall)).toBe(whole);
  });

  test("far from any wall, one looks like a wall drawn there", () => {
    const from: Point = [150, 100];
    const to: Point = [150, 140];
    const secret = withMap([long, side], [window, secretDoor(from, to), door]);
    const wall = withMap([[from, to], side, long], [window, door]);
    expect(serialize(secret)).toBe(serialize(wall));
    expect(serialize(secret)).not.toBe(plain);
  });

  test("walls that only cross, or are only parallel, stay apart", () => {
    const state = withMap([[[0, 0], [90, 90]], [[0, 90], [90, 0]], [[0, 10], [90, 100]]], []); // prettier-ignore
    expect(tableOf(state).scene?.walls.map(({ points }) => points)).toEqual([
      [[0, 0], [90, 90]],
      [[0, 10], [90, 100]],
      [[0, 90], [90, 0]],
    ]); // prettier-ignore
  });

  describe("the largest maps take a few seconds at most", () => {
    const many = (length: number, at: (index: number) => Point): Line =>
      Array.from({ length }, (_, index) => at(index));
    const rows = (at: (index: number, row: number) => Point): Line[] =>
      Array.from({ length: 10 }, (_, row) => many(5_000, (index) => at(index, row)));
    const inBand = (index: number, row: number): Point => [
      (index % 2) * 9 + row / 10,
      (index * 7) % 300,
    ];

    test.each<[string, Line[], Opening[]]>([
      ["zigzags", rows((index, row) => [index / 15, row * 20 + (index % 2) * 9]), []],
      ["a narrow vertical band", rows(inBand), []],
      ["a fine vertical line", rows((index, row) => [row * 20 + (index % 2), index / 20]), []],
      ["a star", rows((index, row) => (index % 2 ? [150, 150] : [index / 20, row * 20])), []],
      [
        "small steps along a secret door",
        rows((index, row) => [index / 15 + row / 150, 50 + (index % 2) / 50]),
        [secretDoor([0, 50], [330, 50])],
      ],
      [
        "a band full of secret doors",
        rows(inBand),
        Array.from({ length: 1_000 }, (_, index) => ({
          ...secretDoor([0, (index * 3) % 300], [9, (index * 7) % 300]),
          id: `s${index}`,
        })),
      ],
    ])(
      "%s",
      (_, lines, openings) => {
        const state = withMap(lines, openings);
        const start = performance.now();
        expect(tableOf(state).scene?.walls.length).toBeGreaterThan(0);
        expect(performance.now() - start).toBeLessThan(10_000);
      },
      30_000,
    );
  });

  describe("walls made once", () => {
    test("give the same view, and are kept until the geometry changes", () => {
      const state = withMap([left, right, side], [secretDoor([100, 50], [130, 50]), door]);
      const walls = toPlayersWalls(sceneOf(state));
      expect(viewOf(state, walls)).toEqual(viewOf(state));
      for (const token of state.tokens) token.position = [1, 1];
      sceneOf(state).openings = [secretDoor([100, 50], [130, 50]), { ...door, state: "open" }];
      expect(toPlayersWalls(sceneOf(state), walls)).toBe(walls);
      sceneOf(state).walls.pop();
      expect(toPlayersWalls(sceneOf(state), walls)).not.toBe(walls);
    });

    test("share no point with the scene, nor with the views made from them", () => {
      // The second secret door is far from any wall, so its own ends are in the result.
      const make = () =>
        withMap([left, right, side], [secretDoor([100, 50], [130, 50]), secretDoor([200, 100], [200, 140])].map((opening, index) => ({ ...opening, id: `s${index}` }))); // prettier-ignore
      const original = structuredClone(make());
      const expected = serialize(original);
      const changed = structuredClone(original);
      const walls = toPlayersWalls(sceneOf(changed));
      const view = viewOf(original, walls);

      const shift = (point: Point) => (point[0] += 50);
      for (const { points } of sceneOf(changed).walls) points.forEach(shift);
      for (const { from, to } of sceneOf(changed).openings) [from, to].forEach(shift);
      expect(JSON.stringify({ type: "view", view: viewOf(original, walls) })).toBe(expected);

      if (view.stage !== "table") throw new Error("Unexpected stage");
      for (const { points } of view.scene?.walls ?? []) points.forEach(shift);
      expect(JSON.stringify({ type: "view", view: viewOf(original, walls) })).toBe(expected);
    });

    test("for another scene are ignored", () => {
      const walls = toPlayersWalls(sceneOf(withMap([long], [])));
      const state = withMap([side], []);
      expect(viewOf(state, walls)).toEqual(viewOf(state));
    });
  });
});

describe("creatures", () => {
  test("the turn of a visible creature has its round", () => {
    const state = richState();
    state.session.turn = { round: 3, creatureId: "guard" };
    expect(tableOf(state).turn).toEqual({ creatureId: "guard", round: 3 });
    expectValid(state);
  });

  describe("the turn of a hidden creature", () => {
    // In turn order: hidden, hero, unplaced (which is hidden too), guard.
    const turnOf = (place: number, round: number) => {
      const state = richState();
      const creatureId = state.session.initiative[place]?.creatureId ?? "";
      state.session.turn = { round, creatureId };
      expectValid(state);
      return state;
    };

    test("passing the turn to it leaves the message as it was", () => {
      expect(serialize(turnOf(2, 4))).toBe(serialize(turnOf(1, 4)));
      expect(serialize(turnOf(0, 5))).toBe(serialize(turnOf(3, 4)));
    });

    test.each([
      [0, 5, "guard", 4],
      [1, 5, "hero", 5],
      [2, 5, "hero", 5],
      [3, 5, "guard", 5],
      [0, 2, "guard", 1],
    ])("place %i of round %i is shown as %s, round %i", (place, round, creatureId, shown) => {
      expect(tableOf(turnOf(place, round)).turn).toEqual({ creatureId, round: shown });
    });
  });

  test("combat that starts on a hidden creature has not started for the players", () => {
    const state = richState();
    const first = state.session.initiative[0]?.creatureId ?? "";
    delete state.session.turn;
    const before = serialize(state);
    state.session.turn = { round: 1, creatureId: first };
    expect(serialize(state)).toBe(before);
    state.session.turn.creatureId = "hero";
    expect(tableOf(state).turn).toEqual({ creatureId: "hero", round: 1 });
  });

  test("a character whose only token is hidden stays out, whatever scene is shown", () => {
    const withHiddenHero = () => {
      const state = richState();
      find(state.tokens, "t-hero").hidden = true;
      return state;
    };
    expect(serialize(withHiddenHero())).not.toMatch(/hero|Mira/);

    const noScene = withHiddenHero();
    delete noScene.scene;
    expect(tableOf(noScene)).toMatchObject({ creatures: [], initiative: [] });
    expectValid(noScene);

    const nextScene = withHiddenHero();
    nextScene.session.sceneId = "s2";
    sceneOf(nextScene).id = "s2";
    expect(serialize(nextScene)).not.toMatch(/hero|Mira/);

    const noneShown = withHiddenHero();
    delete noneShown.scene;
    delete noneShown.session.sceneId;
    expect(serialize(noneShown)).not.toMatch(/hero|Mira/);
  });

  test("a fight among hidden creatures only looks like no fight", () => {
    const state = richState();
    for (const token of state.tokens) token.hidden = true;
    expect(tableOf(state)).toMatchObject({ creatures: [], initiative: [], scene: { tokens: [] } });
    const fight = serialize(state);
    expect(tableOf(state).turn).toBeUndefined();
    state.session.initiative = [];
    delete state.session.turn;
    expect(serialize(state)).toBe(fight);
  });

  test("without a token, a character keeps its place in the order but does not see", () => {
    const state = richState();
    state.tokens = state.tokens.filter(({ creatureId }) => creatureId !== "hero");
    const view = tableOf(state);
    expect(view.initiative).toEqual(["hero", "guard"]);
    expect(find(view.creatures, "hero")).toMatchObject({ sight: undefined });
    state.session.initiative = [];
    delete state.session.turn;
    expect(tableOf(state).creatures.map(({ id }) => id)).toEqual(["guard"]);
    expect(find(tableOf(state).scene?.effects ?? [], "e2").attachedCreatureId).toBeUndefined();
  });

  test("a dead character does not see", () => {
    const state = richState();
    const hero = find(state.creatures, "hero");
    hero.markers = [{ type: "dead", visibility: "everyone" }];
    expect(find(tableOf(state).creatures, "hero")).toMatchObject({ sight: undefined });
    expectValid(state);
  });

  test.each(["blinded", "unconscious"] as const)("a character that is %s does not see", (name) => {
    const state = richState();
    find(state.creatures, "hero").markers.push({
      type: "condition",
      condition: name,
      visibility: "everyone",
    });
    expect(find(tableOf(state).creatures, "hero")).toMatchObject({ sight: undefined });
    expectValid(state);
  });

  test("wounded is for monsters, and only if the campaign shows it", () => {
    const state = richState();
    expect(find(tableOf(state).creatures, "hero")).not.toHaveProperty("wounded");
    const guard = find(state.creatures, "guard");
    guard.hitPoints.current = guard.hitPoints.max;
    expect(find(tableOf(state).creatures, "guard")).toMatchObject({ wounded: false });
    state.campaign.showWounded = false;
    expect(find(tableOf(state).creatures, "guard")).toMatchObject({ wounded: undefined });
  });
});

describe("an unexpected field fails validation", () => {
  const message = () => JSON.parse(serialize(richState())) as object;

  /** The path of every object in a JSON value. */
  function objectPaths(value: unknown, path: string[] = []): string[][] {
    if (typeof value !== "object" || value === null) return [];
    const inner = Object.entries(value).flatMap(([key, item]) => objectPaths(item, [...path, key]));
    return Array.isArray(value) ? inner : [path, ...inner];
  }

  test("in any object of the message", () => {
    const paths = objectPaths(message());
    expect(paths.length).toBeGreaterThan(25);
    for (const path of paths) {
      const changed = message();
      const target = path.reduce<object>(
        (value, key) => (value as Record<string, object>)[key] ?? {},
        changed,
      );
      Object.assign(target, { gmNotes: "x" });
      const result = playersServerMessageSchema.safeParse(changed);
      expect(result.success, path.join(".")).toBe(false);
    }
  });

  test("and so does a secret door", () => {
    const changed = message();
    const json = JSON.stringify(changed).replace('"type":"window"', '"type":"secret_door"');
    expect(playersServerMessageSchema.safeParse(JSON.parse(json)).success).toBe(false);
  });
});
