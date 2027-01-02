import {
  changesSchema,
  commandSchema,
  MAX_SCENES,
  tableStateSchema,
  type CommandType,
} from "@lucerna/schema";
import { describe, expect, test } from "vitest";
import {
  applyChanges,
  applyCommand,
  hasProvisionalGrid,
  provisionalGrid,
  sortScenes,
} from "../src/index.ts";
import { apply, find, IMAGES, makeCommand, makeContext, refuse, tableState } from "./fixtures.ts";

const notFound = (of: string, id: string) => ({ code: "not_found", params: { of, id } });
const notApplicable = { code: "not_applicable", params: {} };
const invalid = (error: object) => ({
  code: "invalid_message",
  params: { errors: [expect.objectContaining(error)], truncated: false },
});

const grid = { size: 70, offsetX: 1, offsetY: 2 };
const newCreature = {
  name: "Ogre",
  armorClass: 11,
  speed: 8,
  maxHitPoints: 59,
  appearances: [
    { name: "Calm", imageId: "look-1" },
    { name: "Angry", imageId: "look-2", size: 2 },
  ],
};
const hero = { kind: "creature", id: "hero" };
const template = { kind: "monster_template", id: "mt1" };

describe("the result", () => {
  test("has only what changed, and the rest is the same object", () => {
    const before = tableState();
    const copy = structuredClone(before);
    const { state, changes, createdIds } = apply(before, "move_token", {
      tokenId: "t-hero",
      position: [5, 6],
    });
    expect(before).toEqual(copy);
    expect(changes).toEqual({ tokens: [{ ...find(before.tokens, "t-hero"), position: [5, 6] }] });
    expect(createdIds).toEqual([]);
    for (const key of [
      "campaign",
      "session",
      "scene",
      "scenes",
      "creatures",
      "monsterTemplates",
      "explorations",
    ] as const) {
      // prettier-ignore
      expect(state[key], key).toBe(before[key]);
    }
    expect(state.tokens.map((token, index) => token === before.tokens[index])).toEqual(
      before.tokens.map(({ id }) => id !== "t-hero"),
    );
  });

  test.each<[CommandType, object]>([
    ["move_token", { tokenId: "t-hero", position: [100, 150] }],
    ["show_scene", { sceneId: "s1" }],
    ["reorder_scenes", { sceneIds: ["s1", "s2", "s3"] }],
    ["edit_creature", { creatureId: "hero", changes: {} }],
    ["set_active_appearance", { creatureId: "hero", appearanceId: "a2" }],
  ])("of a %s that changes nothing is the same state", (type, fields) => {
    const state = tableState();
    expect(apply(state, type, fields)).toMatchObject({ changes: {}, createdIds: [] });
    expect(apply(state, type, fields).state).toBe(state);
  });

  test("gives a client all it needs to follow", () => {
    const before = tableState();
    const { state, changes } = apply(before, "delete_creature", { creatureId: "boss" });
    const received = changesSchema.parse(JSON.parse(JSON.stringify(changes)));
    expect(applyChanges(before, received)).toEqual(state);
  });

  test("never has the id of something that exists", () => {
    const ids = ["hero", "s1", "t-boss", "mt1", "free"];
    const context = { ...makeContext(), newId: () => ids.shift() ?? "" };
    const command = makeCommand("duplicate_creature", { creatureId: "hero" });
    expect(applyCommand(tableState(), command, context)).toMatchObject({ createdIds: ["free"] });
    expect(applyCommand(tableState(), command, { ...context, newId: () => "hero" })).toEqual({
      ok: false,
      error: { code: "internal_error", params: {} },
    });
  });
});

describe("references", () => {
  const appearance = { name: "A", imageId: "look-1" };
  test.each<[CommandType, object, string, string]>([
    ["rename_scene", { sceneId: "x", name: "A" }, "scene", "x"],
    ["delete_scene", { sceneId: "x" }, "scene", "x"],
    ["reorder_scenes", { sceneIds: ["s1", "s2", "x"] }, "scene", "x"],
    ["set_grid", { sceneId: "x", grid }, "scene", "x"],
    ["set_scene_image", { sceneId: "x", imageId: "map-1" }, "scene", "x"],
    ["set_scene_image", { sceneId: "s1", imageId: "x" }, "file", "x"],
    ["create_scene", { name: "A", imageId: "x", grid }, "file", "x"],
    ["show_scene", { sceneId: "x" }, "scene", "x"],
    ["set_framing", { sceneId: "x", area: null }, "scene", "x"],
    ["set_ambient_light", { sceneId: "x", ambientLight: "day" }, "scene", "x"],
    ["set_door_state", { sceneId: "x", openingId: "door", state: "open" }, "scene", "x"],
    ["set_door_state", { sceneId: "s1", openingId: "x", state: "open" }, "opening", "x"],
    ["reveal_secret_door", { sceneId: "s1", openingId: "x" }, "opening", "x"],
    ["create_creature", { kind: "monster", ...newCreature, appearances: [{ name: "A", imageId: "x" }] }, "file", "x"], // prettier-ignore
    ["create_monster_template", { ...newCreature, appearances: [{ name: "A", imageId: "x" }] }, "file", "x"], // prettier-ignore
    ["edit_creature", { creatureId: "x", changes: {} }, "creature", "x"],
    ["edit_creature", { creatureId: "hero", changes: { defaultAppearanceId: "x" } }, "appearance", "x"], // prettier-ignore
    ["duplicate_creature", { creatureId: "x" }, "creature", "x"],
    ["delete_creature", { creatureId: "x" }, "creature", "x"],
    ["edit_monster_template", { templateId: "x", changes: {} }, "monster_template", "x"],
    ["duplicate_monster_template", { templateId: "x" }, "monster_template", "x"],
    ["delete_monster_template", { templateId: "x" }, "monster_template", "x"],
    ["create_monsters_from_template", { templateId: "x", count: 1 }, "monster_template", "x"],
    ["add_appearance", { owner: { ...hero, id: "x" }, appearance }, "creature", "x"],
    ["add_appearance", { owner: hero, appearance: { ...appearance, imageId: "x" } }, "file", "x"],
    ["edit_appearance", { owner: hero, appearanceId: "x", changes: {} }, "appearance", "x"],
    ["edit_appearance", { owner: hero, appearanceId: "a1", changes: { imageId: "x" } }, "file", "x"], // prettier-ignore
    ["remove_appearance", { owner: { ...template, id: "x" }, appearanceId: "a1" }, "monster_template", "x"], // prettier-ignore
    ["remove_appearance", { owner: template, appearanceId: "x" }, "appearance", "x"],
    ["set_active_appearance", { creatureId: "x", appearanceId: "a1" }, "creature", "x"],
    ["set_active_appearance", { creatureId: "hero", appearanceId: "x" }, "appearance", "x"],
    ["place_tokens", { sceneId: "x", tokens: [{ creatureId: "hero", position: [1, 1], size: 1, hidden: false }] }, "scene", "x"], // prettier-ignore
    ["place_tokens", { sceneId: "s1", tokens: [{ creatureId: "x", position: [1, 1], size: 1, hidden: false }] }, "creature", "x"], // prettier-ignore
    ["move_token", { tokenId: "x", position: [1, 1] }, "token", "x"],
    ["move_tokens", { moves: [{ tokenId: "t-hero", position: [1, 1] }, { tokenId: "x", position: [1, 1] }] }, "token", "x"], // prettier-ignore
    ["set_token_hidden", { tokenId: "x", hidden: true }, "token", "x"],
    ["set_tokens_hidden", { tokenIds: ["t-hero", "x"], hidden: true }, "token", "x"],
    ["set_token_size", { tokenId: "x", size: 1 }, "token", "x"],
    ["step_tokens", { sceneId: "x", tokenIds: ["t-hero"], columns: 1, rows: 0 }, "scene", "x"],
    [
      "step_tokens",
      { sceneId: "s1", tokenIds: ["t-hero", "t-boss-3"], columns: 1, rows: 0 },
      "token",
      "t-boss-3",
    ],
    ["remove_token", { tokenId: "x" }, "token", "x"],
    ["set_curtain", { curtain: { lowered: true, imageId: "x" } }, "file", "x"],
  ])("%s %j finds no %s", (type, fields, of, id) => {
    expect(refuse(tableState(), type, fields)).toEqual(notFound(of, id));
  });

  test("what belongs to another campaign does not exist", () => {
    const state = tableState();
    for (const entity of [...state.scenes, ...state.creatures, ...state.monsterTemplates]) {
      entity.campaignId = "c2";
    }
    expect(refuse(state, "show_scene", { sceneId: "s2" })).toEqual(notFound("scene", "s2"));
    expect(refuse(state, "delete_creature", { creatureId: "hero" })).toEqual(
      notFound("creature", "hero"),
    );
    expect(refuse(state, "delete_monster_template", { templateId: "mt1" })).toEqual(
      notFound("monster_template", "mt1"),
    );
  });
});

describe("scenes", () => {
  test("a new one is the last, with the size of its image", () => {
    const { state, createdIds } = apply(tableState(), "create_scene", {
      name: " Mill ",
      imageId: "map-double",
      grid,
    });
    expect(createdIds).toEqual(["new-1"]);
    expect(state.scenes.at(-1)).toMatchObject({
      id: "new-1",
      campaignId: "c1",
      name: "Mill",
      order: 3,
      image: { fileId: "map-double", width: 800, height: 600 },
      grid,
    });
    expect(state.scene?.id).toBe("s1");
  });

  test("there is a limit to how many", () => {
    const state = tableState();
    const [scene] = state.scenes;
    if (!scene) throw new Error("No scene");
    state.scenes = Array.from({ length: MAX_SCENES }, (_, i) => ({ ...scene, id: `s${i}` }));
    expect(refuse(state, "create_scene", { name: "A", imageId: "map-1", grid })).toEqual(
      invalid({ code: "out_of_range", params: { of: "count", max: MAX_SCENES } }),
    );
  });

  test("the GM renames and reorders them", () => {
    const renamed = apply(tableState(), "rename_scene", { sceneId: "s2", name: "Cave" }).state;
    const { state, changes } = apply(renamed, "reorder_scenes", { sceneIds: ["s1", "s3", "s2"] });
    expect(sortScenes(state.scenes).map(({ name }) => name).at(-1)).toBe("Cave"); // prettier-ignore
    expect(changes.scenes?.map(({ id }) => id)).toEqual(["s3", "s2"]);
  });

  test("those stored without a place keep the order they were created in", () => {
    const old = tableState();
    for (const scene of old.scenes) delete scene.order;
    const { state } = apply(old, "create_scene", { name: "New", imageId: "map-1", grid });
    expect(sortScenes(state.scenes).map(({ id }) => id)).toEqual(["s1", "s2", "s3", "new-1"]);
  });

  test("an order without one of them is out of date", () => {
    expect(refuse(tableState(), "reorder_scenes", { sceneIds: ["s1", "s2"] })).toEqual(
      notApplicable,
    );
  });

  test("showing another one goes back to the whole map", () => {
    const { state, changes } = apply(tableState(), "show_scene", { sceneId: "s3" });
    expect(Object.keys(changes)).toEqual(["session"]);
    expect(state.session.sceneId).toBe("s3");
    expect(state.session).not.toHaveProperty("framing");
    expect(state.scene).toBe(find(state.scenes, "s3"));
    expect(state.exploration?.sceneId).toBe("s3");
  });

  test("deleting the one shown takes away all that refers to it", () => {
    const { state, changes } = apply(tableState(), "delete_scene", { sceneId: "s1" });
    expect(changes.deleted).toEqual({
      scenes: ["s1"],
      tokens: ["t-hero", "t-guard", "t-boss"],
      explorations: ["s1"],
    });
    expect(state.scene).toBeUndefined();
    expect(state.exploration).toBeUndefined();
    expect(state.session).not.toHaveProperty("sceneId");
    expect(state.session).not.toHaveProperty("framing");
    expect(state.campaign.tips.map(({ id }) => id)).toEqual(["t1", "t3"]);
    expect(state.session.initiative).toHaveLength(3);
  });

  test("deleting another one leaves the players' screen alone", () => {
    const before = tableState();
    const { state } = apply(before, "delete_scene", { sceneId: "s3" });
    expect(state.session).toBe(before.session);
    expect(state.scene).toBe(before.scene);
  });
});

describe("what is on the map stays on the same point of the drawing", () => {
  test("when the grid changes, nothing else does", () => {
    const before = tableState();
    const { state, changes } = apply(before, "set_grid", { sceneId: "s1", grid });
    expect(changes).toEqual({ scenes: [{ ...before.scene, grid }] });
    expect(state.tokens).toBe(before.tokens);
    expect(state.session).toBe(before.session);
  });

  test("when the image is replaced by one of the same size, only the file changes", () => {
    const before = tableState();
    const { changes } = apply(before, "set_scene_image", { sceneId: "s1", imageId: "map-2" });
    const image = { fileId: "map-2", ...IMAGES["map-2"] };
    expect(changes).toEqual({ scenes: [{ ...before.scene, image }] });
  });

  test("when the image is replaced by a larger copy, all is scaled", () => {
    const { state } = apply(tableState(), "set_scene_image", {
      sceneId: "s1",
      imageId: "map-double",
    });
    expect(state.scene).toMatchObject({
      image: { fileId: "map-double", width: 800, height: 600 },
      grid: { size: 100, offsetX: 20, offsetY: 40 },
      walls: [{ points: [[0, 200], [800, 200]] }],
      openings: [{ from: [80, 200], to: [160, 200] }, { from: [400, 200] }, { from: [600, 200] }],
      lights: [{ position: [60, 60], bright: 4 }],
      zones: [{ polygon: [[0, 0], [800, 0], [800, 200]] }],
      effects: [{ position: [200, 120], shape: { radius: 2 } }, {}, {}],
    }); // prettier-ignore
    expect(state.session.framing).toEqual({ x: 200, y: 100, width: 400, height: 200 });
    expect(find(state.tokens, "t-hero")).toMatchObject({ position: [200, 300], size: 1 });
    expect(find(state.tokens, "t-hero-2").position).toEqual([100, 150]);
    expect(state.explorations.map(({ sceneId }) => sceneId)).toEqual(["s3"]);
  });

  test("an image with other proportions is refused if something is traced on the old one", () => {
    const fields = { imageId: "map-wide" };
    expect(refuse(tableState(), "set_scene_image", { sceneId: "s1", ...fields })).toEqual(
      invalid({ code: "aspect_ratio_mismatch" }),
    );
    const { state } = apply(tableState(), "set_scene_image", { sceneId: "s2", ...fields });
    expect(find(state.scenes, "s2").image).toEqual({ fileId: "map-wide", width: 900, height: 300 });
    expect(find(state.tokens, "t-hero-2").position).toEqual([225, 150]);
  });

  test("a provisional grid is still recognized with an image of other proportions", () => {
    const { state } = apply(tableState(), "set_grid", {
      sceneId: "s2",
      grid: provisionalGrid(find(tableState().scenes, "s2").image),
    });
    for (const imageId of ["map-wide", "map-double"]) {
      const replaced = apply(state, "set_scene_image", { sceneId: "s2", imageId }).state;
      const scene = find(replaced.scenes, "s2");
      expect(scene.grid).toEqual(provisionalGrid(scene.image));
      expect(hasProvisionalGrid(scene)).toBe(true);
    }
    // One that was chosen is only scaled.
    const chosen = apply(tableState(), "set_scene_image", { sceneId: "s2", imageId: "map-wide" });
    expect(hasProvisionalGrid(find(chosen.state.scenes, "s2"))).toBe(false);
  });

  test("an image too small for the grid is refused", () => {
    expect(
      refuse(tableState(), "set_scene_image", { sceneId: "s1", imageId: "map-tiny" }),
    ).toMatchObject({ code: "invalid_message" });
  });
});

describe("framing", () => {
  test("the same framing again changes nothing", () => {
    // The first is the one of the fixture, which was read and not set by a command.
    for (const area of [tableState().session.framing, { x: 1, y: 2, width: 9, height: 9 }, null]) {
      const { state } = apply(tableState(), "set_framing", { sceneId: "s1", area });
      const again = apply(state, "set_framing", { sceneId: "s1", area });
      expect(again.changes).toEqual({});
      expect(again.state).toBe(state);
    }
    const { framing } = tableState().session;
    expect(apply(tableState(), "set_framing", { sceneId: "s1", area: framing }).changes).toEqual(
      {},
    );
  });

  const area = { x: -50, y: 200, width: 150, height: 300 };

  test("keeps the part of the area on the image, until the GM goes back to the map", () => {
    const { state } = apply(tableState(), "set_framing", { sceneId: "s1", area });
    expect(state.session.framing).toEqual({ x: 0, y: 200, width: 100, height: 100 });
    const whole = apply(state, "set_framing", { sceneId: "s1", area: null }).state;
    expect(whole.session).not.toHaveProperty("framing");
  });

  test("is refused outside the image, or for a scene that is no longer shown", () => {
    const outside = { ...area, x: 400 };
    expect(refuse(tableState(), "set_framing", { sceneId: "s1", area: outside })).toEqual(
      invalid({ code: "point_outside_image", path: ["area"] }),
    );
    expect(refuse(tableState(), "set_framing", { sceneId: "s2", area })).toEqual(notApplicable);
  });
});

describe("doors", () => {
  const secret = "SECRET door";
  test("an ordinary one opens and closes", () => {
    const door = { sceneId: "s1", openingId: "door" };
    const { state } = apply(tableState(), "set_door_state", { ...door, state: "open" });
    expect(state.scene?.openings[0]).toMatchObject({ type: "door", state: "open" });
  });

  test("a secret one does not open until it is revealed as an ordinary door", () => {
    const door = { sceneId: "s1", openingId: secret };
    const open = { ...door, state: "open" };
    const before = tableState();
    expect(refuse(before, "set_door_state", open)).toEqual(notApplicable);
    const { state } = apply(before, "reveal_secret_door", door);
    expect(state.scene?.openings[1]).toEqual({
      ...before.scene?.openings[1],
      type: "door",
      state: "closed",
    });
    expect(refuse(state, "reveal_secret_door", door)).toEqual(notApplicable);
    expect(apply(state, "set_door_state", open).state.scene?.openings[1]).toMatchObject({
      state: "open",
    });
  });

  test("a window does not open", () => {
    const window = { sceneId: "s1", openingId: "window", state: "open" };
    expect(refuse(tableState(), "set_door_state", window)).toEqual(notApplicable);
  });
});

describe("creatures and templates", () => {
  test("a new creature is unhurt and has its first appearance", () => {
    const { state, createdIds } = apply(tableState(), "create_creature", {
      kind: "character",
      ...newCreature,
    });
    expect(createdIds).toEqual(["new-1"]);
    const creature = find(state.creatures, "new-1");
    expect(creature).toMatchObject({
      campaignId: "c1",
      kind: "character",
      hitPoints: { current: 59, max: 59, temporary: 0 },
      markers: [],
      appearances: newCreature.appearances,
    });
    expect(creature.defaultAppearanceId).toBe(creature.appearances[0]?.id);
    expect(creature.activeAppearanceId).toBe(creature.defaultAppearanceId);
  });

  test("an edit changes only what it names", () => {
    const before = tableState();
    const changes = { name: "Miranda", armorClass: 18, defaultAppearanceId: "a2" };
    const { state } = apply(before, "edit_creature", { creatureId: "hero", changes });
    expect(find(state.creatures, "hero")).toEqual({ ...before.creatures[0], ...changes });
    const edit = { templateId: "mt1", changes: { maxHitPoints: 20 } };
    expect(apply(before, "edit_monster_template", edit).state.monsterTemplates).toEqual([
      { ...before.monsterTemplates[0], maxHitPoints: 20 },
    ]);
  });

  test("a new size goes to the tokens on every scene, except those resized by hand", () => {
    const before = tableState();
    const token = find(before.tokens, "t-hero");
    before.tokens.push({ ...token, id: "t-big", sceneId: "s3", size: 5 });
    const edit = (size: number) => ({ creatureId: "hero", changes: { size } });
    const { state, changes } = apply(before, "edit_creature", edit(2));
    expect(find(state.creatures, "hero").size).toBe(2);
    expect(changes.tokens?.map(({ id, size }) => [id, size])).toEqual([["t-hero", 2], ["t-hero-2", 2]]); // prettier-ignore
    expect(find(state.tokens, "t-big").size).toBe(5);
    expect(apply(before, "edit_creature", edit(1)).changes.tokens).toBeUndefined();
  });

  // The grid of the fixture has squares of 50 pixels from (10, 20), on 400 × 300 pixels.
  test.each([
    [[85, 95], 2, [110, 120]],
    [[85, 95], 3, [85, 95]],
    [[85, 95], 0.5, [97.5, 107.5]],
    [[385, 245], 4, [310, 220]],
    [[35, 45], 4, [110, 120]],
  ])("a token at %j with the new size %d goes on the grid at %j", (position, size, expected) => {
    const before = tableState();
    const hero = find(before.creatures, "hero");
    const at = (size: number) => ({ creatureId: "hero", changes: { size } });
    const start = apply(before, "move_token", { tokenId: "t-hero", position }).state;
    const { state } = apply(start, "edit_creature", at(size));
    expect(find(state.tokens, "t-hero")).toMatchObject({ size, position: expected });
    // With an appearance that has its own size, it does not look different.
    hero.appearances = hero.appearances.map((look) => ({ ...look, size: 1 }));
    const same = apply({ ...start, creatures: before.creatures }, "edit_creature", at(size)).state;
    expect(find(same.tokens, "t-hero")).toMatchObject({ size, position });
  });

  test("the old size gives back the old place", () => {
    let { state } = apply(tableState(), "move_token", { tokenId: "t-hero", position: [185, 145] });
    for (const size of [2, 1, 4, 1, 3, 2, 1, 0.5, 1]) {
      ({ state } = apply(state, "edit_creature", { creatureId: "hero", changes: { size } }));
    }
    expect(find(state.tokens, "t-hero").position).toEqual([185, 145]);
  });

  test("the size of a template goes to its monsters, and of a creature to its copy", () => {
    const edit = { templateId: "mt1", changes: { size: 3 } };
    let { state } = apply(tableState(), "edit_monster_template", edit);
    const before = state.creatures.length;
    ({ state } = apply(state, "create_monsters_from_template", { templateId: "mt1", count: 1 }));
    const made = state.creatures[before];
    expect(made?.size).toBe(3);
    ({ state } = apply(state, "duplicate_creature", { creatureId: made?.id }));
    expect(state.creatures.at(-1)?.size).toBe(3);
  });

  test("a creature can have no picture, and then get one and lose it", () => {
    const create = { kind: "monster", ...newCreature, appearances: [{ name: "Usual" }] };
    const made = apply(tableState(), "create_creature", create);
    const owner = { kind: "creature", id: made.createdIds[0] };
    const [look] = find(made.state.creatures, "new-1").appearances;
    expect(look).not.toHaveProperty("imageId");
    const edit = (state: ReturnType<typeof tableState>, imageId: string | null) =>
      apply(state, "edit_appearance", { owner, appearanceId: look?.id, changes: { imageId } })
        .state;
    const drawn = edit(made.state, "look-3");
    expect(find(drawn.creatures, "new-1").appearances).toEqual([{ ...look, imageId: "look-3" }]);
    expect(find(edit(drawn, null).creatures, "new-1").appearances).toEqual([look]);
  });

  test.each([
    [7, 5, 5],
    [7, 20, 7],
    [10, 20, 20],
    [0, 20, 0],
  ])("with %i of 10 hit points and a new maximum of %i, it has %i", (current, max, expected) => {
    const state = tableState();
    find(state.creatures, "hero").hitPoints.current = current;
    const edit = { creatureId: "hero", changes: { maxHitPoints: max } };
    expect(find(apply(state, "edit_creature", edit).state.creatures, "hero").hitPoints).toEqual({
      current: expected,
      max,
      temporary: 2,
    });
  });

  test("monsters from a template have the next numbers and their own hit points", () => {
    const add = { templateId: "mt1", count: 3 };
    const { state, createdIds } = apply(tableState(), "create_monsters_from_template", add);
    const added = createdIds.map((id) => find(state.creatures, id));
    expect(added.map(({ name }) => name)).toEqual(["Guard 2", "Guard 3", "Guard 4"]);
    expect(added[0]).toMatchObject({
      kind: "monster",
      templateId: "mt1",
      activeAppearanceId: "a1",
      hitPoints: { current: 11, max: 11 },
      quickCards: [{ id: "q1" }],
    });
    expect(added[0]).not.toHaveProperty("maxHitPoints");
  });

  test.each([
    ["Guard 1", "Guard 2"],
    ["Mira", "Mira 2"],
    ["Unit 12345678", "Unit 12345678 2"],
    ["x".repeat(100), `${"x".repeat(92)} 2`],
    ["🐉".repeat(50), `${"🐉".repeat(46)} 2`],
  ])("a copy of %s is called %s", (name, expected) => {
    const state = tableState();
    find(state.creatures, "hero").name = name;
    state.creatures = state.creatures.filter(({ id }) => id !== "guard");
    const { state: after } = apply(state, "duplicate_creature", { creatureId: "hero" });
    expect(after.creatures.at(-1)?.name).toBe(expected);
  });

  test("a copy is unhurt, without markers and tokens", () => {
    const before = tableState();
    const { state } = apply(before, "duplicate_creature", { creatureId: "guard" });
    expect(state.creatures.at(-1)).toEqual({
      ...find(before.creatures, "guard"),
      id: "new-1",
      name: "Guard 2",
      hitPoints: { current: 10, max: 10, temporary: 0 },
      markers: [],
    });
    expect(state.tokens).toBe(before.tokens);
  });

  test("templates can be created, copied and deleted, and their monsters stay", () => {
    const created = apply(tableState(), "create_monster_template", newCreature).state;
    expect(created.monsterTemplates.at(-1)).toMatchObject({ name: "Ogre", maxHitPoints: 59 });
    const copied = apply(tableState(), "duplicate_monster_template", { templateId: "mt1" }).state;
    expect(copied.monsterTemplates.at(-1)).toMatchObject({ id: "new-1", name: "Guard 2" });
    const before = tableState();
    const { state, changes } = apply(before, "delete_monster_template", { templateId: "mt1" });
    expect(changes).toEqual({ deleted: { monsterTemplates: ["mt1"] } });
    expect(state.creatures).toBe(before.creatures);
  });

  test("deleting a creature takes away its tokens, its effects and its place", () => {
    const { state, changes } = apply(tableState(), "delete_creature", { creatureId: "boss" });
    expect(changes.deleted).toEqual({ creatures: ["boss"], tokens: ["t-boss", "t-boss-3"] });
    expect(state.scenes.flatMap(({ effects }) => effects.map(({ id }) => id))).toEqual(["e1", "e3"]); // prettier-ignore
    expect(state.session.initiative.map(({ creatureId }) => creatureId)).toEqual(["hero", "guard"]);
    // It was the last of the round.
    expect(state.session.turn).toEqual({ round: 3, creatureId: "hero" });
  });

  test("the turn of a deleted creature passes to the next, and then there is none", () => {
    let state = tableState();
    state.session.turn = { round: 2, creatureId: "hero" };
    state = apply(state, "delete_creature", { creatureId: "hero" }).state;
    expect(state.session.turn).toEqual({ round: 2, creatureId: "guard" });
    state = apply(state, "delete_creature", { creatureId: "boss" }).state;
    expect(state.session.turn).toEqual({ round: 2, creatureId: "guard" });
    state = apply(state, "delete_creature", { creatureId: "guard" }).state;
    expect(state.session.initiative).toEqual([]);
    expect(state.session).not.toHaveProperty("turn");
  });
});

describe("appearances", () => {
  const heroOf = (state: ReturnType<typeof tableState>) => find(state.creatures, "hero");

  test("a new one gets its own id, and does not become active", () => {
    const appearance = { name: "Bear", imageId: "look-3", size: 2 };
    const before = tableState();
    heroOf(before).appearances.push({ id: "new-1", name: "B", imageId: "look-1" });
    const { state, createdIds } = apply(before, "add_appearance", { owner: hero, appearance });
    expect(heroOf(state).appearances.at(-1)).toEqual({ id: "new-2", ...appearance });
    expect(heroOf(state).activeAppearanceId).toBe("a2");
    expect(createdIds).toEqual([]);
    const ofTemplate = apply(before, "add_appearance", { owner: template, appearance }).state;
    expect(ofTemplate.monsterTemplates[0]?.appearances).toHaveLength(3);
  });

  test("the schema limits how many", () => {
    const state = tableState();
    heroOf(state).appearances = Array.from({ length: 100 }, (_, index) => ({
      id: `a${index}`,
      name: "A",
      imageId: "look-1",
    }));
    const appearance = { name: "One too many", imageId: "look-3" };
    expect(refuse(state, "add_appearance", { owner: hero, appearance })).toEqual(
      invalid({ code: "out_of_range", path: ["appearances"], params: { of: "count", max: 100 } }),
    );
  });

  test("an edit changes only what it names, and null removes the size", () => {
    const edit = (state: ReturnType<typeof tableState>, changes: object) =>
      apply(state, "edit_appearance", { owner: hero, appearanceId: "a1", changes }).state;
    const old = heroOf(tableState()).appearances[0];
    const large = edit(tableState(), { size: 3, imageId: "look-3" });
    expect(heroOf(large).appearances[0]).toEqual({ ...old, size: 3, imageId: "look-3" });
    const renamed = edit(large, { name: "Spring" });
    expect(heroOf(renamed).appearances[0]).toMatchObject({ name: "Spring", size: 3 });
    expect(heroOf(edit(large, { size: null })).appearances[0]).not.toHaveProperty("size");
  });

  test("removing the active one, or the default, leaves a valid choice", () => {
    const remove = (state: ReturnType<typeof tableState>, appearanceId: string) =>
      apply(state, "remove_appearance", { owner: hero, appearanceId }).state;
    expect(heroOf(remove(tableState(), "a2"))).toMatchObject({
      activeAppearanceId: "a1",
      defaultAppearanceId: "a1",
    });
    const last = remove(tableState(), "a1");
    expect(heroOf(last)).toMatchObject({ activeAppearanceId: "a2", defaultAppearanceId: "a2" });
    expect(refuse(last, "remove_appearance", { owner: hero, appearanceId: "a2" })).toMatchObject({
      code: "invalid_message",
      params: { errors: [{ code: "out_of_range", path: ["appearances"] }] },
    });
  });

  test("the GM chooses the active one", () => {
    const choice = { creatureId: "hero", appearanceId: "a1" };
    const { state } = apply(tableState(), "set_active_appearance", choice);
    expect(heroOf(state).activeAppearanceId).toBe("a1");
  });
});

describe("tokens", () => {
  test("several are placed and moved together", () => {
    const token = (creatureId: string, x: number) => ({ creatureId, position: [x, 1], size: 1, hidden: true }); // prettier-ignore
    const placed = apply(tableState(), "place_tokens", {
      sceneId: "s2",
      tokens: [token("guard", 1), token("boss", 2)],
    });
    expect(placed.createdIds).toEqual(["new-1", "new-2"]);
    expect(placed.state.tokens.slice(-2)).toMatchObject([
      { id: "new-1", sceneId: "s2", creatureId: "guard", hidden: true, controlledBy: [] },
      { id: "new-2", creatureId: "boss" },
    ]);
    const moves = [{ tokenId: "new-1", position: [7, 8] }, { tokenId: "t-hero", position: [9, 9] }]; // prettier-ignore
    const { state } = apply(placed.state, "move_tokens", { moves });
    expect(find(state.tokens, "new-1").position).toEqual([7, 8]);
    expect(find(state.tokens, "t-hero").position).toEqual([9, 9]);
  });

  const placeOf = (creatureId: string) => ({ creatureId, position: [1, 1], size: 1, hidden: true });

  test("a creature is once on each scene, and otherwise none of the command is placed", () => {
    const refused = { code: "already_placed", params: { creatureId: "hero" } };
    const place = (...ids: string[]) => ({ sceneId: "s2", tokens: ids.map(placeOf) });
    expect(refuse(tableState(), "place_tokens", place("guard", "hero"))).toEqual(refused);
    const { state } = apply(tableState(), "remove_token", { tokenId: "t-hero-2" });
    expect(refuse(state, "place_tokens", place("hero", "guard", "hero"))).toEqual(refused);
    const placed = apply(state, "place_tokens", place("hero", "guard")).state;
    expect(refuse(placed, "place_tokens", place("hero"))).toEqual(refused);
  });

  test("the same creature stored twice on a scene still loads, moves and goes away", () => {
    const before = tableState();
    before.tokens.push({ ...find(before.tokens, "t-hero"), id: "t-again" });
    expect(tableStateSchema.safeParse(before).success).toBe(true);
    const moved = apply(before, "move_token", { tokenId: "t-again", position: [7, 7] }).state;
    const { state } = apply(moved, "remove_token", { tokenId: "t-again" });
    expect(state.tokens).toEqual(tableState().tokens);
  });

  test("several are hidden or shown together", () => {
    const hide = { tokenIds: ["t-hero", "t-guard", "t-boss"], hidden: true };
    const { state, changes } = apply(tableState(), "set_tokens_hidden", hide);
    expect(changes.tokens?.map(({ id }) => id)).toEqual(["t-hero", "t-guard"]);
    const shown = apply(state, "set_tokens_hidden", { ...hide, hidden: false }).state;
    expect(shown.tokens.every(({ hidden }) => !hidden)).toBe(true);
  });

  test("one is hidden, resized and removed", () => {
    let { state } = apply(tableState(), "set_token_hidden", { tokenId: "t-hero", hidden: true });
    ({ state } = apply(state, "set_token_size", { tokenId: "t-hero", size: 2 }));
    expect(find(state.tokens, "t-hero")).toMatchObject({ hidden: true, size: 2 });
    const removed = apply(state, "remove_token", { tokenId: "t-hero" });
    expect(removed.changes).toEqual({ deleted: { tokens: ["t-hero"] } });
    expect(removed.state.creatures).toBe(state.creatures);
  });
});

describe("a step", () => {
  const step = (columns: number, rows: number, ...tokenIds: string[]) => ({ sceneId: "s1", tokenIds, columns, rows }); // prettier-ignore

  test("starts from where the token is when the command arrives", () => {
    let { state } = apply(tableState(), "move_token", { tokenId: "t-hero", position: [85, 95] });
    ({ state } = apply(state, "step_tokens", step(1, 0, "t-hero")));
    ({ state } = apply(state, "step_tokens", step(0, 1, "t-hero")));
    expect(find(state.tokens, "t-hero").position).toEqual([135, 145]);
  });

  test("follows the size on the map, and a group stops together at the border", () => {
    const before = tableState();
    const look = find(before.creatures, "hero").appearances.find(({ id }) => id === "a2");
    if (look) look.size = 2;
    find(before.tokens, "t-hero").position = [110, 120];
    find(before.tokens, "t-guard").position = [335, 145];
    const both = step(1, 0, "t-hero", "t-guard");
    const { state } = apply(before, "step_tokens", both);
    expect(find(state.tokens, "t-hero").position).toEqual([160, 120]);
    expect(find(state.tokens, "t-guard").position).toEqual([385, 145]);
    expect(apply(state, "step_tokens", both).changes).toEqual({});
  });
});

describe("a token that looks larger or smaller goes on the grid and inside the map", () => {
  /** The hero at a place, with appearances of these sizes, of which the second is active. */
  const at = (position: [number, number], ...sizes: (number | undefined)[]) => {
    const state = tableState();
    find(state.tokens, "t-hero").position = position;
    const creature = find(state.creatures, "hero");
    creature.appearances = creature.appearances.map((look, index) => {
      const size = sizes[index];
      return { ...look, ...(size !== undefined && { size }) };
    });
    return state;
  };
  const placeIn = ({ state }: ReturnType<typeof apply>) => find(state.tokens, "t-hero").position;
  const owner = { kind: "creature", id: "hero" };
  const choose = (appearanceId: string) => ({ creatureId: "hero", appearanceId });

  test("with set_token_size", () => {
    const large = { tokenId: "t-hero", size: 2 };
    expect(placeIn(apply(at([85, 95]), "set_token_size", large))).toEqual([110, 120]);
    const huge = { tokenId: "t-hero", size: 4 };
    expect(placeIn(apply(at([385, 245]), "set_token_size", huge))).toEqual([310, 220]);
    // The appearance has its own size, so nothing is seen.
    expect(placeIn(apply(at([85, 95], undefined, 1), "set_token_size", large))).toEqual([85, 95]);
  });

  test("with another active appearance, on every scene, and back", () => {
    const chosen = apply(at([85, 95], 2), "set_active_appearance", choose("a1"));
    expect(placeIn(chosen)).toEqual([110, 120]);
    expect(find(chosen.state.tokens, "t-hero").size).toBe(1);
    expect(chosen.changes.tokens?.map(({ id }) => id)).toEqual(["t-hero", "t-hero-2"]);
    expect(placeIn(apply(chosen.state, "set_active_appearance", choose("a2")))).toEqual([85, 95]);
    const same = apply(at([86, 97]), "set_active_appearance", choose("a1"));
    expect(same.changes.tokens).toBeUndefined();
  });

  test("when the active appearance is resized or removed", () => {
    const edit = (appearanceId: string, size: number | null) => ({ owner, appearanceId, changes: { size } }); // prettier-ignore
    expect(placeIn(apply(at([385, 245]), "edit_appearance", edit("a2", 4)))).toEqual([310, 220]);
    expect(placeIn(apply(at([110, 120], 1, 2), "edit_appearance", edit("a2", null)))).toEqual([85, 95]); // prettier-ignore
    expect(apply(at([85, 95]), "edit_appearance", edit("a1", 4)).changes.tokens).toBeUndefined();
    const remove = { owner, appearanceId: "a2" };
    expect(placeIn(apply(at([85, 95], 2), "remove_appearance", remove))).toEqual([110, 120]);
  });
});

test("what the players know of a scene goes with it, and with its creatures", () => {
  const state = tableState();
  state.session.knownCreatureIds = ["guard", "boss"];
  state.session.preparedSceneId = "s3";
  const sessionAfter = (type: CommandType, fields: object) => apply(state, type, fields).state.session; // prettier-ignore
  expect(sessionAfter("delete_creature", { creatureId: "guard" }).knownCreatureIds).toEqual(["boss"]); // prettier-ignore
  expect(sessionAfter("show_scene", { sceneId: "s2" })).toMatchObject({
    knownCreatureIds: [],
    preparedSceneId: "s3",
  });
  expect(sessionAfter("show_scene", { sceneId: "s3" }).preparedSceneId).toBeUndefined();
  expect(sessionAfter("delete_scene", { sceneId: "s3" })).not.toHaveProperty("preparedSceneId");
  expect(sessionAfter("delete_scene", { sceneId: "s1" }).knownCreatureIds).toEqual([]);
});

test("the last step that can be undone comes with the changes", () => {
  const before = tableState();
  const lastStep = { id: 4, command: "next_turn" as const, creatureIds: ["hero"], expired: [] };
  const state = applyChanges(before, { lastStep });
  expect(state.lastStep).toEqual(lastStep);
  expect(applyChanges(state, {}).lastStep).toBe(lastStep);
  expect(applyChanges(state, { lastStep: null })).not.toHaveProperty("lastStep");
});

test("the settings of the table change only the session", () => {
  const curtain = { lowered: true, imageId: "curtain" };
  expect(apply(tableState(), "set_curtain", { curtain }).state.session.curtain).toEqual(curtain);
  const italian = apply(tableState(), "set_players_screen_language", { language: "it" });
  expect(Object.keys(italian.changes)).toEqual(["session"]);
  const day = { sceneId: "s1", ambientLight: "day" };
  expect(apply(tableState(), "set_ambient_light", day).state.scene?.ambientLight).toBe("day");
});

test("the commands of the next phases are refused as not supported yet", () => {
  const creatureIds = ["hero"];
  const later: [CommandType, object][] = [
    ["set_vision_mode", { visionMode: "party" }],
    ["apply_damage", { creatureIds, amount: 1 }],
    ["apply_healing", { creatureIds, amount: 1 }],
    ["add_marker", { creatureIds, marker: { type: "dead", visibility: "everyone" } }],
    ["remove_marker", { creatureIds, marker: { type: "dead" } }],
    ["next_turn", { from: { round: 1, creatureId: "hero" } }],
    ["reorder_initiative", { creatureIds }],
    ["add_combatants", { combatants: [{ creatureId: "hero", result: 3 }] }],
    ["remove_combatants", { creatureIds: ["hero"] }],
    ["set_initiative", { results: [{ creatureId: "hero", result: 3 }] }],
    ["start_combat", {}],
    ["previous_turn", { from: { round: 1, creatureId: "hero" } }],
    ["end_combat", {}],
    ["set_temporary_hit_points", { creatureIds: ["hero"], amount: 3 }],
    ["set_hit_points", { creatureId: "hero", current: 3 }],
    ["set_death_saves", { creatureId: "hero", successes: 1, failures: 0 }],
    ["add_quick_card", { owner: { kind: "creature", id: "hero" }, card: { name: "N", text: "" } }], // prettier-ignore
    ["edit_quick_card", { owner: { kind: "creature", id: "hero" }, cardId: "q1", changes: {} }],
    ["remove_quick_card", { owner: { kind: "creature", id: "hero" }, cardId: "q1" }],
    ["reorder_quick_cards", { owner: { kind: "creature", id: "hero" }, cardIds: ["q1"] }],
    ["set_quick_card_uses", { creatureId: "hero", cardId: "q1", remaining: 0 }],
    ["take_rest", { creatureIds: ["hero"], rest: "long_rest" }],
    ["add_tip", { tip: { scope: "scene", sceneId: "s1", text: "T" } }],
    ["edit_tip", { tipId: "t1", tip: { scope: "general", text: "T" } }],
    ["remove_tip", { tipId: "t1" }],
    ["reorder_tips", { tipIds: ["t1"] }],
    ["prepare_scene", { sceneId: "s1" }],
    ["paint_fog", { sceneId: "s1", action: "cover", shape: { type: "brush", points: [[1, 1]], radius: 9 } }], // prettier-ignore
    ["clear_fog", { sceneId: "s1" }],
    ["clear_exploration", { sceneId: "s1" }],
    ["undo", { stepId: 1 }],
  ];
  expect(commandSchema.options).toHaveLength(66);
  for (const [type, fields] of later) {
    expect(refuse(tableState(), type, fields), type).toEqual({
      code: "not_applicable",
      params: { reason: "not_supported" },
    });
  }
});
