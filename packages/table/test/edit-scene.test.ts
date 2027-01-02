import {
  parseEntity,
  sceneSchema,
  type Opening,
  type Point,
  type Scene,
  type TableState,
  type Zone,
} from "@lucerna/schema";
import { pointSegmentDistance, prepareObstacles, segment } from "@lucerna/engine";
import { describe, expect, test } from "vitest";
import {
  addWall,
  applyCommand,
  deleteElements,
  EMPTY_HISTORY,
  insertOpening,
  isDone,
  makeStep,
  moveCorner,
  moveElements,
  playersView,
  record,
  redo,
  undo,
  type History,
  type SceneEdit,
  type Step,
} from "../src/index.ts";
import { door, emptyScene, randomEdit, wall } from "./editing-fixtures.ts";
import { apply, find, makeCommand, makeContext, tableState } from "./fixtures.ts";
import { makeRandom } from "./random-commands.ts";

const withScene = (scene: Scene): TableState => {
  const state = tableState();
  const scenes = state.scenes.map((other) => (other.id === scene.id ? scene : other));
  const shown = { ...state, session: { ...state.session, sceneId: scene.id }, scenes, scene };
  delete shown.session.framing;
  return { ...shown, exploration: undefined };
};
const sceneOf = (state: TableState) => find(state.scenes, "s3");

function run(state: TableState, edit: SceneEdit) {
  // Through the text of a message, as on the network.
  const { type, ...fields } = JSON.parse(JSON.stringify(edit)) as SceneEdit;
  return applyCommand(state, makeCommand(type, fields), makeContext());
}
function accept(state: TableState, edit: SceneEdit): TableState {
  const result = run(state, edit);
  if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result.error)}`);
  return result.state;
}
const errorOf = (state: TableState, edit: SceneEdit) => {
  const result = run(state, edit);
  return result.ok ? null : result.error;
};
const refused = (reason: string, id?: string) => ({
  code: "not_applicable",
  params: id === undefined ? { reason } : { reason, id },
});
function stepOf(before: Scene, after: Scene): Step {
  const step = makeStep(before, after);
  if (!step) throw new Error("Nothing changed");
  return step;
}

const zone = (id: string, ...polygon: Point[]): Zone => ({ id, type: "indoor", polygon });
const bowTie = zone("bow", [0, 0], [100, 100], [100, 0], [0, 100]);

const drawn = (): Scene => ({
  ...emptyScene(),
  walls: [
    { ...wall("Wall n. 1", [100, 100], [300, 100]), note: "thick", confidence: 0.5 },
    wall("w2", [300, 100], [300, 300]),
  ],
  openings: [door("d", [150, 100], [200, 100])],
  lights: [{ id: "l", position: [200, 200], bright: 4, dim: 4, color: "#ffb066" }],
  zones: [zone("z", [100, 100], [300, 100], [300, 300])],
});

describe("an edit", () => {
  test("names only what changed", () => {
    const { edit } = stepOf(drawn(), moveCorner(drawn(), [300, 100], [300, 50]));
    expect(edit.put.map(({ element }) => element.id)).toEqual(["Wall n. 1", "w2", "d"]);
    expect(edit.remove.map(({ id }) => id)).toEqual(["Wall n. 1", "w2", "d"]);
    expect(makeStep(drawn(), drawn())).toBeUndefined();
  });

  test("is small even on a large map, and so is what takes it back", () => {
    const walls = Array.from({ length: 500 }, (_, i) => wall(`w${i}`, [i, 0], [i, 600]));
    const scene = { ...drawn(), walls };
    const { edit, undo } = stepOf(scene, moveCorner(scene, [7, 0], [7, 9]));
    expect(JSON.stringify(edit).length).toBeLessThan(300);
    expect(JSON.stringify(undo).length).toBeLessThan(300);
  });

  test("leaves what another window did to other elements", () => {
    const mine = stepOf(drawn(), moveCorner(drawn(), [300, 300], [350, 300]));
    const other = stepOf(drawn(), addWall(drawn(), [[0, 0], [50, 0]], "other")); // prettier-ignore
    const both = accept(accept(withScene(drawn()), other.edit), mine.edit);
    expect(sceneOf(both).walls.map(({ id }) => id)).toEqual(["Wall n. 1", "w2", "other"]);
    expect(sceneOf(accept(both, mine.undo)).walls).toEqual([
      ...drawn().walls,
      wall("other", [0, 0], [50, 0]),
    ]);
  });

  test("is refused as a whole if one element changed, went away or is already there", () => {
    const state = withScene(drawn());
    const move = stepOf(drawn(), moveElements(drawn(), new Set(["w2", "l"]), [9, 9], { stretch: false })); // prettier-ignore
    const changed = apply(state, "edit_scene", stepOf(drawn(), { ...drawn(), lights: [] }).edit);
    expect(errorOf(changed.state, move.edit)).toEqual(refused("changed_elsewhere", "l"));
    const add = stepOf(drawn(), addWall(drawn(), [[0, 0], [50, 0]], "new")); // prettier-ignore
    const added = accept(state, add.edit);
    expect(errorOf(added, add.edit)).toEqual(refused("changed_elsewhere", "new"));
    // With the id of something of another kind too.
    const taking = stepOf(drawn(), addWall(drawn(), [[0, 0], [50, 0]], "l")); // prettier-ignore
    expect(errorOf(state, taking.edit)).toEqual(refused("changed_elsewhere", "l"));
  });

  test("cannot take the id of an effect", () => {
    const effects = find(tableState().scenes, "s1").effects;
    const scene = { ...drawn(), effects };
    const { edit } = stepOf(scene, addWall(scene, [[0, 0], [50, 0]], "e1")); // prettier-ignore
    expect(errorOf(withScene(scene), edit)).toMatchObject({
      params: { errors: [{ code: "duplicate_id" }] },
    });
  });

  test("outside the image, or beyond the limits, is refused by the schema", () => {
    const scene = { ...drawn(), walls: [...drawn().walls, wall("out", [0, 0], [801, 0])] };
    const { edit } = stepOf(drawn(), scene);
    expect(errorOf(withScene(drawn()), edit)).toMatchObject({
      code: "invalid_message",
      params: { errors: [{ code: "point_outside_image" }] },
    });
  });

  test("changes the ambient light too, unless someone else did", () => {
    const { edit, undo } = stepOf(drawn(), { ...drawn(), ambientLight: "twilight" });
    const after = accept(withScene(drawn()), edit);
    expect(sceneOf(after).ambientLight).toBe("twilight");
    expect(sceneOf(accept(after, undo))).toEqual(drawn());
    const other = apply(after, "set_ambient_light", { sceneId: "s3", ambientLight: "day" });
    expect(errorOf(other.state, undo)).toEqual(refused("changed_elsewhere"));
  });
});

describe("openings off the walls", () => {
  test("no edit can leave one there, not even one that does not name it", () => {
    const state = withScene(drawn());
    const noWall = stepOf(drawn(), { ...drawn(), walls: [] });
    expect(errorOf(state, noWall.edit)).toEqual(refused("opening_off_wall", "d"));
    const aside = { ...drawn(), openings: [door("d", [150, 110], [200, 110])] };
    expect(errorOf(state, stepOf(drawn(), aside).edit)).toEqual(refused("opening_off_wall", "d"));
  });

  test("one a little longer than its wall does not stop a wall that starts beside it", () => {
    const scene = { ...emptyScene(), walls: [wall("w", [0, 100], [98.5, 100])], openings: [door("d", [50, 100], [100, 100])] }; // prettier-ignore
    const { edit } = stepOf(scene, addWall(scene, [[101.5, 100], [200, 100]], "new")); // prettier-ignore
    expect(sceneOf(accept(withScene(scene), edit)).walls).toHaveLength(2);
  });

  test("an undo cannot take a wall away from the door that another window put on it", () => {
    const scene = emptyScene();
    const draw = stepOf(scene, addWall(scene, [[0, 100], [300, 100]], "w")); // prettier-ignore
    const walls = accept(withScene(scene), draw.edit);
    const inserted = insertOpening(sceneOf(walls), [50, 100], {
      opening: { id: "d", type: "window" },
      width: 50,
      reach: 5,
    });
    if (!inserted.ok) throw new Error("There is room");
    const both = accept(walls, stepOf(sceneOf(walls), inserted.scene).edit);
    expect(errorOf(both, draw.undo)).toEqual(refused("opening_off_wall", "d"));
  });

  test("one that came from an import can stay, move, go and come back", () => {
    const scene = { ...drawn(), openings: [door("loose", [20, 400], [60, 400])] };
    const state = withScene(scene);
    const steps = [
      moveElements(scene, new Set(["loose"]), [5, 5], { stretch: false }),
      deleteElements(scene, new Set(["loose", "w2"])),
      // A wall under it, which the undo takes away.
      addWall(scene, [[0, 400], [90, 400]], "under"), // prettier-ignore
    ].map((after) => stepOf(scene, after));
    for (const { edit, undo } of steps) {
      expect(sceneOf(accept(accept(state, edit), undo))).toEqual(scene);
    }
  });
});

describe("zones that cross themselves", () => {
  test("are refused, new or changed", () => {
    const zones = [{ ...bowTie, id: "z" }];
    const changed = stepOf(drawn(), { ...drawn(), zones });
    expect(errorOf(withScene(drawn()), changed.edit)).toEqual(refused("zone_crosses_itself", "z"));
    const added = stepOf(drawn(), { ...drawn(), zones: [...drawn().zones, bowTie] });
    expect(errorOf(withScene(drawn()), added.edit)).toEqual(refused("zone_crosses_itself", "bow"));
  });

  test("stored before still load, do not stop other edits, and come back with an undo", () => {
    const scene = { ...drawn(), zones: [bowTie] };
    expect(parseEntity(sceneSchema, scene).ok).toBe(true);
    const state = withScene(scene);
    accept(state, stepOf(scene, moveCorner(scene, [300, 300], [350, 300])).edit);
    const { edit, undo } = stepOf(scene, { ...scene, zones: [{ ...bowTie, polygon: [[0, 0], [9, 0], [9, 9]] }] }); // prettier-ignore
    expect(sceneOf(accept(accept(state, edit), undo))).toEqual(scene);
  });
});

/** Takes back or does again one step, as a window does. */
function travel(state: TableState, history: History, go: typeof undo) {
  const move = go(history);
  if (!move) return { state, history };
  return { state: accept(state, move.edit), history: move.accepted };
}

describe("the history", () => {
  test.each(Array.from({ length: 30 }, (_, seed) => seed))(
    "takes back and does again any sequence exactly, seed %i",
    (seed) => {
      const random = makeRandom(seed);
      let count = 0;
      const newId = () => `n${++count}`;
      // With what only an import can bring.
      const start = sceneSchema.parse({ ...drawn(), zones: [...drawn().zones, bowTie], openings: [...drawn().openings, door("loose", [20, 400], [60, 400])] }); // prettier-ignore
      let state = withScene(start);
      let history = EMPTY_HISTORY;
      /** The scene after each step in the history. */
      let past: string[] = [JSON.stringify(start)];
      for (let action = 0; action < 150; action++) {
        const go = random.chance(0.35) ? undo : random.chance(0.3) ? redo : undefined;
        if (go) {
          for (let times = Math.ceil(random.next() * 6); times > 0; times--) {
            ({ state, history } = travel(state, history, go));
            expect(JSON.stringify(sceneOf(state))).toBe(past[history.done.length]);
          }
          continue;
        }
        const before = sceneOf(state);
        const after = randomEdit(before, random, newId);
        const step = makeStep(before, after);
        if (!step) continue;
        const result = run(state, step.edit);
        if (!result.ok) {
          // The zone of the import was moved with the rest.
          expect(result.error).toEqual(refused("zone_crosses_itself", "bow"));
          continue;
        }
        state = result.state;
        expect(sceneOf(state)).toEqual(after);
        past = [...past.slice(0, history.done.length + 1), JSON.stringify(sceneOf(state))];
        history = record(history, step);
      }
      while (history.done.length > 0) ({ state, history } = travel(state, history, undo));
      expect(sceneOf(state)).toEqual(start);
      while (history.undone.length > 0) ({ state, history } = travel(state, history, redo));
      expect(JSON.stringify(sceneOf(state))).toBe(past.at(-1));
    },
  );

  test("a step that is refused does not stop the ones before it", () => {
    const first = stepOf(drawn(), { ...drawn(), lights: [] });
    const scene = { ...drawn(), lights: [] };
    const second = stepOf(scene, moveCorner(scene, [300, 300], [350, 300]));
    let state = accept(accept(withScene(drawn()), first.edit), second.edit);
    // Another window moves the same corner.
    const now = sceneOf(state);
    state = accept(state, stepOf(now, moveCorner(now, [350, 300], [360, 300])).edit);
    const move = undo(record(record(EMPTY_HISTORY, first), second));
    if (!move) throw new Error("There is something to undo");
    expect(errorOf(state, move.edit)).toEqual(refused("changed_elsewhere", "w2"));
    const back = travel(state, move.refused, undo);
    expect(sceneOf(back.state).lights).toEqual(drawn().lights);
    expect(back.history.done).toEqual([]);
  });

  test("a new step forgets what was taken back, and there is a limit", () => {
    const step = stepOf(drawn(), { ...drawn(), lights: [] });
    expect(record({ done: [], undone: [step] }, step)).toEqual({ done: [step], undone: [] });
    let history = EMPTY_HISTORY;
    for (let i = 0; i < 300; i++) history = record(history, step);
    expect(history.done).toHaveLength(200);
    expect(undo(EMPTY_HISTORY)).toBeUndefined();
    expect(redo(EMPTY_HISTORY)).toBeUndefined();
  });

  test("after a lost answer, the scene tells if the edit was done", () => {
    const scene = { ...drawn(), ambientLight: "day" as const };
    const steps = [
      moveCorner(scene, [300, 100], [300, 50]),
      deleteElements(scene, new Set(["l"])),
      { ...scene, ambientLight: "night" as const },
    ].map((after) => stepOf(scene, after));
    for (const { edit, undo } of steps) {
      expect(isDone(scene, edit)).toBe(false);
      const after = sceneOf(accept(withScene(scene), edit));
      expect(isDone(after, edit)).toBe(true);
      expect(isDone(after, undo)).toBe(false);
      expect(isDone(sceneOf(accept(withScene(after), undo)), undo)).toBe(true);
    }
  });

  test("a door opened by a click is a step too", () => {
    const before = withScene(drawn());
    const click = { sceneId: "s3", openingId: "d", state: "open" };
    const { state } = apply(before, "set_door_state", click);
    const { undo } = stepOf(sceneOf(before), sceneOf(state));
    expect(sceneOf(accept(state, undo))).toEqual(drawn());
  });
});

test("the grid moves nothing of what was drawn, and the doors stay in their place", () => {
  const before = withScene(drawn());
  const { state } = apply(before, "set_grid", { sceneId: "s3", grid: { size: 61.3, offsetX: 7, offsetY: -3 } }); // prettier-ignore
  const { grid, ...rest } = sceneOf(state);
  expect({ ...rest, grid: drawn().grid }).toEqual(drawn());
  expect(grid.size).toBe(61.3);
  expect(prepareObstacles(sceneOf(state))).toEqual(prepareObstacles(drawn()));
});

describe("what the players receive", () => {
  const viewAll = (scene: Scene) => {
    const state = withScene(scene);
    return playersView({ ...state, session: { ...state.session, visionMode: "everything" } });
  };
  const viewOf = (scene: Scene) => JSON.stringify(viewAll(scene));
  const isSecret = ({ type }: Opening) => type === "secret_door";

  /** The message without the ids, which are places in the lists. */
  const shownIn = (scene: Scene) => {
    const view = viewAll(scene);
    if (view.stage !== "table" || !view.scene) throw new Error("No scene");
    const { openings, ...rest } = view.scene;
    return { rest: JSON.stringify(rest), openings };
  };

  test("is the same with and without the secret doors, whatever the GM draws", () => {
    let secrets = 0;
    let overlaps = 0;
    for (let seed = 0; seed < 150; seed++) {
      const random = makeRandom(seed);
      let count = 0;
      let state = withScene(drawn());
      for (let action = 0; action < 60; action++) {
        const scene = sceneOf(state);
        const after = randomEdit(scene, random, () => `SECRET ${++count}`);
        const step = makeStep(scene, after);
        if (step) state = accept(state, step.edit);
      }
      const scene = sceneOf(state);
      secrets += scene.openings.filter(isSecret).length;
      const openings = scene.openings.filter((opening) => !isSecret(opening));
      expect(viewOf(scene)).not.toMatch(/SECRET|secret/);
      const [withSecrets, without] = [shownIn(scene), shownIn({ ...scene, openings })];
      expect(withSecrets.rest).toBe(without.rest);
      if (viewOf(scene) === viewOf({ ...scene, openings })) continue;
      // A wall was moved over another: the secret door hides a part of a visible one. What is left is on
      // the same line, as if it had been drawn shorter.
      overlaps++;
      for (const { from, to } of withSecrets.openings) {
        const isPart = without.openings.some(
          (whole) =>
          [from, to].every(([x, y]) => pointSegmentDistance(x, y, segment(whole.from, whole.to)) <= 1e-6), // prettier-ignore
        );
        expect(isPart).toBe(true);
      }
    }
    expect(secrets).toBeGreaterThan(100);
    expect(overlaps).toBeLessThan(5);
  }, 20_000);

  test("a new opening never shares a place with a secret door, not even one of a wall almost parallel", () => {
    for (let seed = 0; seed < 1_000; seed++) {
      const random = makeRandom(seed);
      const rise = random.next() * 60 - 30;
      let scene: Scene = { ...emptyScene(), walls: [wall("a", [100, 300], [700, 300]), wall("b", [100, 300 - rise], [700, 300 + rise])] }; // prettier-ignore
      for (let added = 0; added < 8; added++) {
        const opening = random.chance(0.5)
          ? ({ id: `o${added}`, type: "secret_door", state: "closed" } as const)
          : ({ id: `o${added}`, type: "window" } as const);
        const point: Point = [100 + random.next() * 600, 290 + random.next() * 20];
        const result = insertOpening(scene, point, { opening, width: 40, reach: 40 });
        if (result.ok) scene = result.scene;
      }
      const openings = scene.openings.filter((opening) => !isSecret(opening));
      expect(viewOf(scene)).toBe(viewOf({ ...scene, openings }));
    }
  });

  test("does not change for a secret door with another wall a few pixels away", () => {
    const scene = { ...emptyScene(), walls: [wall("a", [100, 100], [500, 100]), wall("b", [300, 101], [300, 400])] }; // prettier-ignore
    const inserted = insertOpening(scene, [280, 100], {
      opening: { id: "s", type: "secret_door", state: "closed" },
      width: 40,
      reach: 5,
    });
    if (!inserted.ok) throw new Error("There is room");
    expect(viewOf(inserted.scene)).toBe(viewOf(scene));
  });

  test("has the same walls with and without them, with walls 0 to 5 pixels apart and openings that touch or overlap", () => {
    let touching = 0;
    for (let seed = 0; seed < 3_000; seed++) {
      const random = makeRandom(seed);
      const near = () => (random.chance(0.5) ? Math.floor(random.next() * 6) : random.next() * 5);
      const isSlanted = random.chance(0.5);
      const on = (x: number, off = 0): Point => [x, 200 + off + (isSlanted ? (x - 100) * 0.37 : 0)];
      const walls = [
        wall("main", on(100), on(300), on(600)),
        wall("beside", on(150 + near(), near()), on(450, near())),
        wall("after", on(600 + near(), near()), on(700)),
      ];
      for (let index = 0; index < 4; index++) {
        const x = 120 + random.next() * 460;
        walls.push(wall(`t${index}`, on(x, near()), [x + random.next() * 50, 590]));
      }
      let scene: Scene = { ...emptyScene(), walls };
      for (let added = 0; added < 6; added++) {
        const kind = random.chance(0.6)
          ? ({ id: `o${added}`, type: "secret_door", state: "closed" } as const)
          : ({ id: `o${added}`, type: "window" } as const);
        // Near an end of a wall, or of an opening, more often than not.
        const ends = [...scene.walls.flatMap(({ points }) => points), ...scene.openings.flatMap(({ from, to }) => [from, to])]; // prettier-ignore
        const [x] = random.pick(ends, [300, 200]);
        const at = Math.min(570, Math.max(130, x + (random.next() * 60 - 30)));
        const result = insertOpening(scene, on(at), { opening: kind, width: 30, reach: 9 });
        if (result.ok) scene = result.scene;
        else if (random.chance(0.3)) {
          // Only an import, or a wall moved over another, can do this.
          const [from, to] = at < 300 ? [on(at - 20), on(Math.min(300, at + 20))] : [on(Math.max(300, at - 20)), on(at + 20)]; // prettier-ignore
          scene = { ...scene, openings: [...scene.openings, { ...kind, from, to }] };
        }
      }
      const openings = scene.openings.filter((opening) => !isSecret(opening));
      if (openings.length === scene.openings.length) continue;
      touching++;
      expect(shownIn(scene).rest, String(seed)).toBe(shownIn({ ...scene, openings }).rest);
    }
    expect(touching).toBeGreaterThan(2_000);
  }, 20_000);

  test("does not change when a secret door is added, moved or deleted", () => {
    const scene = drawn();
    const inserted = insertOpening(scene, [270, 100], {
      opening: { id: "s", type: "secret_door", state: "closed" },
      width: 50,
      reach: 5,
    });
    if (!inserted.ok) throw new Error("There is room");
    expect(viewOf(inserted.scene)).toBe(viewOf(scene));
    const moved = moveElements(inserted.scene, new Set(["s"]), [-20, 0], { stretch: false });
    expect(moved).not.toEqual(inserted.scene);
    expect(viewOf(moved)).toBe(viewOf(scene));
  });

  test("is an ordinary door, closed, once it is revealed", () => {
    const secret = { ...door("s", [210, 100], [260, 100]), type: "secret_door" as const, state: "closed" as const }; // prettier-ignore
    const scene = { ...drawn(), openings: [...drawn().openings, secret] };
    const { state } = apply(withScene(scene), "reveal_secret_door", { sceneId: "s3", openingId: "s" }); // prettier-ignore
    const ordinary = { ...drawn(), openings: [...drawn().openings, door("s", [210, 100], [260, 100])] }; // prettier-ignore
    expect(viewOf(sceneOf(state))).toBe(viewOf(ordinary));
  });
});
