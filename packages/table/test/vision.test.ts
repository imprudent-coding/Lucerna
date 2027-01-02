import { decodeMask } from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import { playersView } from "../src/index.ts";
import { find } from "./fixtures.ts";
import { at, PLACES, Rooms, roomsState } from "./rooms.ts";

const openDoor = (game: Rooms, state = "open") =>
  game.run("set_door_state", { sceneId: "s1", openingId: "o", state });
/** In the line of the door, in the right room: Ann sees it when the door is open. */
const BEHIND_DOOR = at(5, 2);

describe("the modes", () => {
  const inFight = (visionMode: string) => {
    const game = new Rooms({ visionMode });
    game.fight("ann", "bob", "orc");
    return game;
  };

  test("the party sees what any of the characters does", () => {
    const game = inFight("party");
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
    expect(game.view.highlightedId).toBeUndefined();
    game.condition("bob", "blinded");
    expect(game.seen).toEqual(["ann", "bob"]);
  });

  test("with the active one only, the others are seen like anyone else", () => {
    const game = inFight("active_only");
    expect(game.seen).toEqual(["ann"]);
    expect(game.view.turn?.creatureId).toBe("ann");
    // Bob saw the orc before the fight.
    expect(game.view.initiative).toEqual(["ann", "bob", "orc"]);
    game.next();
    expect(game.seen).toEqual(["bob", "orc", "rat"]);
    expect(game.view.initiative).toEqual(["ann", "bob", "orc"]);
    // The turn of an enemy is of the whole party.
    game.next();
    expect(game.view.turn?.creatureId).toBe("orc");
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
    game.run("end_combat");
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
  });

  test("the highlighted one changes with the turn, and the tokens do not", () => {
    const game = inFight("active_highlighted");
    for (const id of ["ann", "bob", undefined]) {
      expect(game.view.highlightedId).toBe(id);
      expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
      game.next();
    }
  });

  test("everything has no fog, and what is hidden stays so", () => {
    const game = new Rooms({ visionMode: "everything", names: ["ann", "orc", "rat"] });
    expect(game.seen).toEqual(["ann", "orc", "rat"]);
    game.run("set_token_hidden", { tokenId: "t-orc", hidden: true });
    expect(game.seen).toEqual(["ann", "rat"]);
    expect(game.view.scene?.exploration).toBeUndefined();
    // The party has explored only what it sees, and the players have met who was on the screen.
    expect(game.has("seen", PLACES.ann)).toBe(true);
    expect(game.has("seen", PLACES.orc)).toBe(false);
    expect(game.state.session.knownCreatureIds).toEqual(["rat"]);
    game.run("set_vision_mode", { visionMode: "party" });
    expect(game.seen).toEqual(["ann"]);
  });

  test("the turn of an enemy never seen changes nothing for the players", () => {
    for (const visionMode of ["active_only", "active_highlighted", "party"]) {
      const game = new Rooms({ visionMode, names: ["ann", "orc"] });
      game.fight("ann", "orc");
      const before = JSON.stringify(game.view);
      game.next();
      expect(game.state.session.turn?.creatureId).toBe("orc");
      expect(JSON.stringify(game.view)).toBe(before);
    }
  });

  test("a monster that is met can have the turn, and then the others look too", () => {
    const game = new Rooms({ visionMode: "active_only" });
    game.fight("ann", "orc", "bob");
    // Hidden and shown again while only Ann looks, so that nobody has met them.
    for (const tokenId of ["t-orc", "t-rat"]) {
      game.run("set_token_hidden", { tokenId, hidden: true });
      game.run("set_token_hidden", { tokenId, hidden: false });
    }
    game.next();
    expect(game.seen).toEqual(["ann"]);
    openDoor(game);
    expect(game.seen).toEqual(["ann", "bob"]);
    // Ann sees the orc, whose turn it is: so Bob looks, and sees the rat.
    game.move("orc", BEHIND_DOOR);
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
    expect(game.view.turn?.creatureId).toBe("orc");
    expect(game.state.session.knownCreatureIds).toEqual(["orc", "rat"]);
  });
});

describe("who looks", () => {
  test.each(["blinded", "unconscious"])("a character that is %s sees only itself", (condition) => {
    const game = new Rooms();
    game.condition("bob", condition);
    expect(game.seen).toEqual(["ann", "bob"]);
    expect(game.view.creatures.find(({ id }) => id === "bob")).not.toHaveProperty("sight.darkvision"); // prettier-ignore
  });

  test("a dead one too, and not one that is down and awake", () => {
    const game = new Rooms();
    const marker = { type: "dead", visibility: "gm_only" };
    game.run("add_marker", { creatureIds: ["bob"], marker });
    expect(game.seen).toEqual(["ann", "bob"]);
    game.run("remove_marker", { creatureIds: ["bob"], marker: { type: "dead" } });
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
  });

  test("a blinded one does not see who shares its place", () => {
    const game = new Rooms({ names: ["bob", "orc"] });
    game.condition("bob", "blinded");
    game.move("orc", PLACES.bob);
    expect(game.seen).toEqual(["bob"]);
  });

  test("in the dark, only within darkvision or where there is light", () => {
    const game = new Rooms({ ambientLight: "night", names: ["bob", "orc", "rat"] });
    expect(game.seen).toEqual(["bob"]);
    const changes = { darkvision: 2.5 };
    game.run("edit_creature", { creatureId: "bob", changes });
    // At 2.24 squares, and the rat at the same distance on the other side.
    expect(game.seen).toEqual(["bob", "orc", "rat"]);
    game.run("edit_creature", { creatureId: "bob", changes: { darkvision: 1 } });
    expect(game.seen).toEqual(["bob"]);

    const lights = [{ id: "l", position: at(5, 5), bright: 1, dim: 1 }];
    const lit = new Rooms({ ambientLight: "night", names: ["bob", "orc", "rat"], lights });
    expect(lit.seen).toEqual(["bob", "orc"]);
    lit.run("set_ambient_light", { sceneId: "s1", ambientLight: "twilight" });
    expect(lit.seen).toEqual(["bob", "orc", "rat"]);
  });

  test("a hidden character does not look, and a hidden monster is never seen", () => {
    const game = new Rooms();
    game.run("set_token_hidden", { tokenId: "t-orc", hidden: true });
    expect(game.seen).toEqual(["ann", "bob", "rat"]);
    game.run("set_token_hidden", { tokenId: "t-bob", hidden: true });
    expect(game.seen).toEqual(["ann"]);
  });
});

describe("walls and openings", () => {
  const between = (opening: object) => {
    const game = new Rooms({ opening, names: ["ann", "orc"] });
    game.move("orc", BEHIND_DOOR);
    return game;
  };

  test("a window and an open door let see, a closed one and a secret one do not", () => {
    expect(between({ type: "window" }).seen).toEqual(["ann", "orc"]);
    expect(between({ type: "door", state: "open" }).seen).toEqual(["ann", "orc"]);
    expect(between({ type: "door", state: "closed" }).seen).toEqual(["ann"]);
    const secret = between({ type: "secret_door", state: "closed" });
    expect(secret.seen).toEqual(["ann"]);
    secret.run("reveal_secret_door", { sceneId: "s1", openingId: "o" });
    expect(secret.seen).toEqual(["ann"]);
    openDoor(secret);
    expect(secret.seen).toEqual(["ann", "orc"]);
  });

  test("a door opened and closed shows who is behind it only while it is open, and the place stays", () => {
    const game = between({ type: "door", state: "closed" });
    expect(game.has("seen", BEHIND_DOOR)).toBe(false);
    openDoor(game);
    openDoor(game, "closed");
    expect(game.seen).toEqual(["ann"]);
    expect(game.has("seen", BEHIND_DOOR)).toBe(true);
    expect(game.has("seen", at(5, 5))).toBe(false);
  });

  test("the edge of a token beyond a wall, or beside an opening, is not enough", () => {
    const game = between({ type: "door", state: "closed" });
    // A tenth of its width, as when the wall is not quite on the grid.
    game.move("orc", [440, 250]);
    expect(game.seen).toEqual(["ann"]);
    game.move("orc", [405, 250]);
    expect(game.seen).toEqual(["ann", "orc"]);
  });

  test("a large creature is seen by a part as large as for a small one", () => {
    const game = between({ type: "door", state: "open" });
    game.run("set_token_size", { tokenId: "t-orc", size: 4 });
    game.move("orc", [600, 400]);
    expect(game.seen).toEqual(["ann", "orc"]);
    openDoor(game, "closed");
    expect(game.seen).toEqual(["ann"]);
  });
});

test("a monster that walks in and out of sight: its name, then its token, then only its name", () => {
  const game = new Rooms({ opening: { type: "door", state: "open" }, names: ["ann", "orc"] });
  game.fight("ann", "orc");
  const orc = () => game.view.creatures.find(({ id }) => id === "orc");
  expect(JSON.stringify(game.view)).not.toMatch(/orc|look-3/);
  game.move("orc", BEHIND_DOOR);
  expect(game.view.initiative).toEqual(["ann", "orc"]);
  expect(orc()).toMatchObject({ name: "The orc", imageId: "look-3", wounded: false });
  game.move("orc", PLACES.orc);
  game.run("apply_damage", { creatureIds: ["orc"], amount: 1 });
  expect(game.seen).toEqual(["ann"]);
  expect(orc()).toEqual({ kind: "monster", id: "orc", name: "The orc", markers: [] });
  expect(JSON.stringify(game.view)).not.toMatch(/look-3|t-orc/);

  // Hidden and shown again out of sight, it is as if they had never met.
  game.run("set_token_hidden", { tokenId: "t-orc", hidden: true });
  game.run("set_token_hidden", { tokenId: "t-orc", hidden: false });
  expect(JSON.stringify(game.view)).not.toContain("orc");
  // And so if it leaves the scene.
  game.move("orc", BEHIND_DOOR);
  game.run("remove_token", { tokenId: "t-orc" });
  const placed = { creatureId: "orc", position: PLACES.orc, size: 1, hidden: false };
  game.run("place_tokens", { sceneId: "s1", tokens: [placed] });
  expect(JSON.stringify(game.view)).not.toContain("orc");
});

test.each([
  ["under the curtain", "set_curtain", { curtain: { lowered: true } }, { curtain: { lowered: false } }], // prettier-ignore
  ["while frozen", "set_vision_mode", { visionMode: "frozen" }, { visionMode: "party" }],
] as const)("%s the players learn nothing, and then only what is in sight", (_, type, stop, go) => {
  const game = new Rooms({ names: ["ann", "orc", "rat"] });
  game.run(type, stop);
  const learned = () => [game.state.session.knownCreatureIds, game.state.explorations];
  const before = learned();
  game.move("ann", PLACES.bob);
  game.move("ann", PLACES.ann);
  openDoor(game);
  expect(learned()).toEqual(before);
  game.run(type, go);
  expect(game.state.session.knownCreatureIds).toEqual([]);
  // Through the door, but not where Ann went in the meantime.
  expect(game.has("seen", BEHIND_DOOR)).toBe(true);
  expect(game.has("seen", PLACES.orc)).toBe(false);
});

test("a monster hidden under the curtain is not known any more when it rises", () => {
  const game = new Rooms();
  game.fight("ann", "orc");
  game.run("set_curtain", { curtain: { lowered: true } });
  game.run("set_token_hidden", { tokenId: "t-orc", hidden: true });
  game.run("set_curtain", { curtain: { lowered: false } });
  expect(JSON.stringify(game.view)).not.toContain("orc");
});

test("the first view of an older campaign has what its first command will save", () => {
  for (const visionMode of ["party", "active_only", "active_highlighted"]) {
    const state = roomsState({ visionMode });
    expect(state.explorations).toEqual([]);
    const game = new Rooms({ visionMode });
    expect(game.state.explorations).toHaveLength(1);
    const first = playersView(state);
    expect({ ...first, language: "it" }).toEqual(game.view);
  }
});

test("each scene keeps what was explored", () => {
  const game = new Rooms({ names: ["ann"] });
  const [explored] = game.state.explorations;
  game.run("show_scene", { sceneId: "s2" });
  const placed = { creatureId: "ann", position: at(0, 0), size: 1, hidden: false };
  game.run("place_tokens", { sceneId: "s2", tokens: [placed] });
  expect(game.state.exploration).toMatchObject({ sceneId: "s2" });
  game.run("show_scene", { sceneId: "s1" });
  expect(game.state.explorations).toHaveLength(2);
  expect(game.state.exploration).toEqual(explored);
});

describe("the fog of the GM", () => {
  const room = (left: number) => ({ type: "rectangle", area: { x: left, y: 0, width: 400, height: 600 } }); // prettier-ignore
  const paint = (game: Rooms, action: string, shape: object) =>
    game.run("paint_fog", { sceneId: "s1", action, shape });
  const spot = ([x, y]: readonly [number, number], radius = 60) => ({ type: "brush", points: [[x, y]], radius }); // prettier-ignore

  test("covering hides the monsters that the characters look at, but not the characters", () => {
    const game = new Rooms();
    paint(game, "cover", room(400));
    expect(game.seen).toEqual(["ann", "bob"]);
    game.undo();
    expect(game.seen).toEqual(["ann", "bob", "orc", "rat"]);
    paint(game, "cover", spot(PLACES.orc));
    expect(game.seen).toEqual(["ann", "bob", "rat"]);
  });

  test("a monster under the cover is never met, not even by its name", () => {
    const game = new Rooms({ names: ["ann", "orc"] });
    game.fight("ann", "orc");
    paint(game, "cover", room(0));
    game.move("orc", at(2, 2));
    expect(JSON.stringify(game.view)).not.toContain("orc");
    paint(game, "erase", room(0));
    expect(game.seen).toEqual(["ann", "orc"]);
  });

  test("revealing shows the place and never who is there", () => {
    const game = new Rooms({ names: ["ann", "orc"] });
    paint(game, "reveal", room(400));
    expect(JSON.stringify(game.view)).not.toContain("orc");
    const { exploration } = game.view.scene ?? {};
    const cells = (mask = "") => decodeMask(mask).reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0); // prettier-ignore
    expect(cells(exploration?.explored)).toBeGreaterThan(1.9 * cells(game.state.exploration?.seen));
    expect(game.has("seen", PLACES.orc)).toBe(false);
  });

  test("the party does not explore what is covered, and erasing gives back exactly what there was", () => {
    const game = new Rooms({ names: ["ann"] });
    const { seen } = game.state.exploration ?? {};
    paint(game, "cover", room(400));
    game.move("ann", PLACES.bob);
    game.move("ann", PLACES.ann);
    paint(game, "erase", room(400));
    expect(game.state.exploration).toEqual({ ...game.state.exploration, seen });
    expect(game.state.exploration).not.toHaveProperty("covered");
  });

  test("the last stroke wins", () => {
    const game = new Rooms({ names: ["ann"] });
    const place = PLACES.orc;
    const masks = () => [game.has("covered", place), game.has("revealed", place)];
    paint(game, "cover", spot(place));
    expect(masks()).toEqual([true, false]);
    paint(game, "reveal", spot(place));
    expect(masks()).toEqual([false, true]);
    paint(game, "cover", spot(place));
    expect(masks()).toEqual([true, false]);
    game.undo();
    expect(masks()).toEqual([false, true]);
    paint(game, "erase", spot(place));
    expect(masks()).toEqual([false, false]);
  });

  test("undoing a stroke keeps what the party explored since", () => {
    const game = new Rooms({ names: ["ann"] });
    paint(game, "reveal", spot(at(6, 5)));
    game.move("ann", PLACES.bob);
    game.undo();
    expect(game.has("revealed", at(6, 5))).toBe(false);
    expect(game.has("seen", PLACES.orc)).toBe(true);
  });

  test("clearing the fog leaves what was explored, and the other way round", () => {
    const game = new Rooms({ names: ["ann"] });
    game.move("ann", PLACES.bob);
    paint(game, "reveal", spot(at(6, 5)));
    const { seen } = game.state.exploration ?? {};
    game.run("clear_fog", { sceneId: "s1" });
    expect(game.state.exploration?.seen).toBe(seen);
    expect(game.has("revealed", at(6, 5))).toBe(false);
    game.undo();

    game.run("clear_exploration", { sceneId: "s1" });
    expect(game.has("seen", PLACES.ann)).toBe(false);
    expect(game.has("seen", PLACES.bob)).toBe(true);
    expect(game.has("revealed", at(6, 5))).toBe(true);
    // Added to what was explored since.
    game.move("ann", PLACES.ann);
    game.undo();
    expect(game.state.exploration?.seen).toBe(seen);
  });

  test("what would change nothing is not a step", () => {
    const game = new Rooms({ names: ["ann"] });
    expect(paint(game, "erase", room(0))).toEqual({});
    expect(game.run("clear_fog", { sceneId: "s1" })).toEqual({});
    // All of it is still in sight.
    expect(game.run("clear_exploration", { sceneId: "s1" })).toEqual({});
    expect(game.run("clear_fog", { sceneId: "s2" })).toEqual({});
    expect(game.run("clear_exploration", { sceneId: "s2" })).toEqual({});
    expect(game.steps).toEqual([]);
  });

  test("a scene can be covered before it is shown", () => {
    const game = new Rooms({ names: ["ann", "orc"] });
    game.run("paint_fog", { sceneId: "s2", action: "cover", shape: room(0) });
    const tokens = [
      { creatureId: "ann", position: at(1, 1), size: 1, hidden: false },
      { creatureId: "orc", position: at(2, 1), size: 1, hidden: false },
    ];
    game.run("place_tokens", { sceneId: "s2", tokens });
    game.run("show_scene", { sceneId: "s2" });
    expect(game.seen).toEqual(["ann"]);
    expect(JSON.stringify(game.view)).not.toContain("orc");
  });
});

describe("another image or another scale", () => {
  test("the grid moves no cell", () => {
    const game = new Rooms();
    const before = game.state.explorations;
    // So large that no light or darkvision changes what is seen by day.
    game.run("set_grid", { sceneId: "s1", grid: { size: 90, offsetX: 3, offsetY: 4 } });
    expect(game.state.explorations).toEqual(before);
  });

  test("a smaller copy keeps the fog, and no covered monster appears", () => {
    const game = new Rooms({ names: ["bob", "orc"] });
    const shape = { type: "brush", points: [PLACES.orc], radius: 60 };
    game.run("paint_fog", { sceneId: "s1", action: "cover", shape });
    game.run("paint_fog", { sceneId: "s1", action: "reveal", shape: { ...shape, points: [at(1, 1)] } }); // prettier-ignore
    for (const imageId of ["map-1", "map-double", "map-2"]) {
      game.run("set_scene_image", { sceneId: "s1", imageId });
      const half = imageId === "map-double" ? 1 : 0.5;
      const scaled = ([x, y]: readonly [number, number]) => [x * half, y * half] as const;
      expect(game.seen).toEqual(["bob"]);
      expect(game.has("covered", scaled(PLACES.orc))).toBe(true);
      expect(game.has("covered", scaled(at(5, 3)))).toBe(false);
      expect(game.has("revealed", scaled(at(1, 1)))).toBe(true);
      expect(game.has("seen", scaled(at(1, 1)))).toBe(false);
      expect(game.has("seen", scaled(PLACES.bob))).toBe(true);
    }
    // The cells are other ones now, so there is no fog to give back, and the step goes all the same.
    const before = game.state.explorations;
    game.undo();
    expect(game.state.explorations).toEqual(before);
    expect(game.steps).toHaveLength(1);
  });

  test("with another drawing only what was covered stays", () => {
    const game = new Rooms({ names: ["ann", "orc"] });
    const rectangle = (x: number) => ({ type: "rectangle", area: { x, y: 0, width: 400, height: 600 } }); // prettier-ignore
    game.run("paint_fog", { sceneId: "s2", action: "cover", shape: rectangle(400) });
    game.run("paint_fog", { sceneId: "s2", action: "reveal", shape: rectangle(0) });
    game.run("set_scene_image", { sceneId: "s2", imageId: "map-wide" });
    const exploration = game.state.explorations.find(({ sceneId }) => sceneId === "s2");
    expect(exploration).not.toHaveProperty("revealed");
    expect(exploration?.covered).toMatch(/[^A=]/);
    expect(find(game.state.scenes, "s2").image.width).toBe(900);
  });
});

describe("daylight that enters an indoor zone", () => {
  /** The right room has a roof, and Ann is outside. */
  const roofed = (opening: object, ambientLight = "day") => {
    const state = roomsState({ opening, names: ["ann", "orc"], ambientLight });
    const [scene] = state.scenes;
    if (!scene) throw new Error("There is no scene");
    scene.zones = [{ id: "z", type: "indoor", polygon: [[400, 0], [800, 0], [800, 600], [400, 600]] }]; // prettier-ignore
    const game = new Rooms();
    game.state = { ...state, scene };
    game.move("orc", BEHIND_DOOR);
    return game;
  };

  test("through a window the players receive what it lights, and nothing at night", () => {
    expect(roofed({ type: "window" }).seen).toEqual(["ann", "orc"]);
    expect(roofed({ type: "window" }, "twilight").seen).toEqual(["ann", "orc"]);
    expect(roofed({ type: "window" }, "night").seen).toEqual(["ann"]);
    expect(roofed({ type: "window" }).has("seen", BEHIND_DOOR)).toBe(true);
    expect(roofed({ type: "window" }).has("seen", at(7, 5))).toBe(false);
  });

  test("it enters when a door opens", () => {
    const game = roofed({ type: "door", state: "closed" });
    expect(game.seen).toEqual(["ann"]);
    openDoor(game);
    expect(game.seen).toEqual(["ann", "orc"]);
  });

  test("a secret door gives what a wall does", () => {
    const secret = roofed({ type: "secret_door", state: "closed" });
    const wall = roofed({ type: "secret_door", state: "closed" });
    const scenes = wall.state.scenes.map((scene) => ({ ...scene, openings: [] }));
    wall.state = { ...wall.state, scenes, scene: scenes[0] };
    wall.move("orc", BEHIND_DOOR);
    expect(secret.view).toEqual(wall.view);
    expect(secret.seen).toEqual(["ann"]);
  });
});
