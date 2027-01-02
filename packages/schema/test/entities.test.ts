import { describe, expect, test } from "vitest";
import type { z } from "zod";
import {
  campaignSchema,
  creatureSchema,
  effectSchema,
  explorationSchema,
  idSchema,
  monsterTemplateSchema,
  parseEntity,
  parseVttScene,
  publicUserSchema,
  sceneSchema,
  sessionSchema,
  tokenSchema,
  toPublicUser,
  userSchema,
  type SceneErrorCode,
  type SceneErrorParams,
} from "../src/index.ts";
import * as valid from "./entity-fixtures.ts";
import { validFiles } from "./fixtures.ts";

const without = (object: object, ...keys: string[]) =>
  Object.fromEntries(Object.entries(object).filter(([name]) => !keys.includes(name)));

function parseValid<Entity>(schema: z.ZodType<Entity>, input: unknown): Entity {
  const result = parseEntity(schema, input);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.entity;
}

test.each<[string, z.ZodType, unknown]>([
  ["a campaign", campaignSchema, valid.campaign],
  ["a character", creatureSchema, valid.character],
  ["a monster", creatureSchema, valid.monster],
  ["a monster without a template", creatureSchema, without(valid.monster, "templateId")],
  ["a monster template", monsterTemplateSchema, valid.template],
  ["a scene with every kind of effect", sceneSchema, valid.scene],
  ["a token", tokenSchema, valid.token],
  ["a token with users", tokenSchema, { ...valid.token, controlledBy: ["u1", "u2"] }],
  ["a session", sessionSchema, valid.session],
  ["a session before combat", sessionSchema, without(valid.session, "turn", "sceneId")],
  [
    "a session waiting for a result",
    sessionSchema,
    { ...valid.session, initiative: [{ creatureId: "k1", result: null }] },
  ],
  ["an exploration", explorationSchema, valid.exploration],
])("accepts %s, unchanged", (_, schema, input) => {
  expect(parseValid(schema, input)).toEqual(input);
});

test("fills in the optional fields", () => {
  expect(parseValid(userSchema, valid.user)).toEqual({ ...valid.user, disabled: false });
  expect(
    parseValid(campaignSchema, without(valid.campaign, "gmNotes", "tips", "showWounded")),
  ).toMatchObject({ gmNotes: "", tips: [], showWounded: false });
  expect(
    parseValid(
      creatureSchema,
      without(valid.monster, "markers", "quickCards", "darkvision", "initiativeBonus"),
    ),
  ).toMatchObject({ markers: [], quickCards: [], darkvision: 0, initiativeBonus: 0 });
  expect(parseValid(tokenSchema, without(valid.token, "controlledBy")).controlledBy).toEqual([]);
  expect(
    parseValid(sessionSchema, without(valid.session, "visionMode", "initiative", "turn")),
  ).toMatchObject({ visionMode: "active_highlighted", initiative: [] });
});

type ExpectedError = {
  [Code in SceneErrorCode]: [Code, (string | number)[], SceneErrorParams[Code]];
}[SceneErrorCode];

function rejects(
  schema: z.ZodType,
  base: object,
  cases: [name: string, change: object, ...errors: ExpectedError[]][],
) {
  test.each(cases.map(([name, change, ...errors]) => ({ name, change, errors })))(
    "rejects $name",
    ({ change, errors }) => {
      expect(parseEntity(schema, { ...base, ...change })).toEqual({
        ok: false,
        errors: errors.map(([code, path, params]) => ({ code, path, params })),
        truncated: false,
      });
    },
  );
}

describe("ids", () => {
  test.each(["../secret.png", "/etc/passwd", "https://example.com/a.png", "a b", "a.png", "a\n"])(
    "rejects %j",
    (id) => {
      expect(parseEntity(idSchema, id)).toMatchObject({ errors: [{ code: "bad_id" }] });
    },
  );

  test("are not empty and not too long", () => {
    expect(parseEntity(idSchema, "")).toMatchObject({ errors: [{ code: "out_of_range" }] });
    expect(parseEntity(idSchema, "x".repeat(101))).toMatchObject({
      errors: [{ code: "out_of_range" }],
    });
  });
});

describe("texts", () => {
  const named = (name: string) => parseEntity(userSchema, { ...valid.user, name });

  test.each(["Ada\nB", "Ada\n", "a\tb", "a\0", "a\x1b[0m", "a\x85", "a\u2028b"])(
    "a name cannot be %j",
    (name) => {
      expect(named(name)).toMatchObject({
        errors: [{ code: "control_character", path: ["name"] }],
      });
    },
  );

  test.each(["", " \u00a0\u3000", "\u200b", "\u2060 \u00ad", "\u3164", "\u2800", "\u202e"])(
    "a name cannot be invisible: %j",
    (name) => {
      expect(named(name)).toMatchObject({ errors: [{ code: "blank_text", path: ["name"] }] });
    },
  );

  test.each(["Élodie d'Été", "龍", "👩‍🚀", "7", "?"])("a name can be %s", (name) => {
    expect(named(name).ok).toBe(true);
  });

  const write = (text: string) => [
    parseEntity(campaignSchema, {
      ...valid.campaign,
      gmNotes: text,
      tips: [{ id: "t1", scope: "general", text }],
    }),
    parseEntity(creatureSchema, { ...valid.monster, quickCards: [{ id: "q", name: "n", text }] }),
  ];

  test("notes, tips and cards can have newlines and tabs, and no other control character", () => {
    expect(write("one\n\ttwo").map(({ ok }) => ok)).toEqual([true, true]);
    for (const text of ["a\0b", "a\r\nb", "a\x1bb"]) {
      const code = "control_character";
      expect(write(text)).toMatchObject([
        {
          errors: [
            { code, path: ["gmNotes"] },
            { code, path: ["tips", 0, "text"] },
          ],
        },
        { errors: [{ code, path: ["quickCards", 0, "text"] }] },
      ]);
    }
  });

  test("a tip cannot be invisible", () => {
    const tips = [{ id: "t1", scope: "general", text: "\n\u200b" }];
    expect(parseEntity(campaignSchema, { ...valid.campaign, tips })).toMatchObject({
      errors: [{ code: "blank_text", path: ["tips", 0, "text"] }],
    });
  });
});

test("ids in errors are cut to 100 characters", () => {
  const long = "x".repeat(10_000);
  const id = "x".repeat(100);
  const wall = { ...valid.scene.walls[0], id: long };
  const custom = {
    type: "custom",
    id: long,
    name: "Marked",
    color: "#aa0000",
    visibility: "everyone",
  };
  const results = [
    parseEntity(tokenSchema, { ...valid.token, controlledBy: [long, long] }),
    parseEntity(sceneSchema, { ...valid.scene, walls: [wall, wall] }),
    parseEntity(creatureSchema, { ...valid.monster, markers: [custom, custom] }),
    parseEntity(creatureSchema, { ...valid.monster, activeAppearanceId: long }),
    parseEntity(sessionSchema, { ...valid.session, turn: { round: 1, creatureId: long } }),
  ];
  const codes = ["duplicate_id", "duplicate_id", "duplicate_id", "unknown_reference", "unknown_reference"]; // prettier-ignore
  for (const [index, result] of results.entries()) {
    expect(result).toMatchObject({
      errors: expect.arrayContaining([
        expect.objectContaining({ code: codes[index], params: { id } }),
      ]) as unknown,
    });
  }
});

describe("user", () => {
  rejects(userSchema, valid.user, [
    ["a blank name", { name: "  " }, ["blank_text", ["name"], {}]],
    [
      "another role",
      { role: "owner" },
      ["invalid_value", ["role"], { allowed: ["administrator", "gm", "player"] }],
    ],
    [
      "another language",
      { language: "fr" },
      ["invalid_value", ["language"], { allowed: ["en", "it"] }],
    ],
    ["no password hash", { passwordHash: undefined }, ["missing_field", ["passwordHash"], {}]],
    [
      "a disabled flag that is not a boolean",
      { disabled: 1 },
      ["wrong_type", ["disabled"], { expected: "boolean" }],
    ],
  ]);

  test("the public user has no password hash", () => {
    const user = parseValid(userSchema, { ...valid.user, language: "it" });
    const publicUser = toPublicUser(user);
    expect(publicUser).toEqual({
      id: "u1",
      name: "Ada",
      role: "gm",
      language: "it",
      disabled: false,
    });
    expect(parseEntity(publicUserSchema, publicUser).ok).toBe(true);
    expect(parseEntity(publicUserSchema, user)).toMatchObject({
      errors: [{ code: "unknown_key", path: ["passwordHash"] }],
    });
  });
});

describe("campaign", () => {
  const tip = { id: "t1", scope: "general", text: "Rest." };
  rejects(campaignSchema, valid.campaign, [
    [
      "another unit",
      { distanceUnit: "squares" },
      ["invalid_value", ["distanceUnit"], { allowed: ["metres", "feet"] }],
    ],
    [
      "a scene tip without its scene",
      { tips: [{ ...tip, scope: "scene" }] },
      ["missing_field", ["tips", 0, "sceneId"], {}],
    ],
    [
      "a general tip with a scene",
      { tips: [{ ...tip, sceneId: "s1" }] },
      ["unknown_key", ["tips", 0, "sceneId"], { key: "sceneId" }],
    ],
    ["a tip twice", { tips: [tip, tip] }, ["duplicate_id", ["tips", 1, "id"], { id: "t1" }]],
    [
      "too many tips",
      { tips: Array(1_001).fill(tip) },
      ["out_of_range", ["tips"], { of: "count", max: 1_000 }],
    ],
    [
      "long notes",
      { gmNotes: "x".repeat(20_001) },
      ["out_of_range", ["gmNotes"], { of: "length", max: 20_000 }],
    ],
  ]);
});

describe("creature", () => {
  const appearance = { id: "a1", name: "Spring", imageId: "f1" };
  const card = { id: "q1", name: "Shove" };
  const down = { type: "down", deathSaves: { successes: 0, failures: 0 }, visibility: "everyone" };

  rejects(creatureSchema, valid.monster, [
    ["no kind", { kind: undefined }, ["missing_field", ["kind"], {}]],
    [
      "a character with a template",
      { kind: "character" },
      ["unknown_key", ["templateId"], { key: "templateId" }],
    ],
    [
      "more hit points than the maximum",
      { hitPoints: { current: 12, max: 11 } },
      ["out_of_range", ["hitPoints", "current"], { of: "value", max: 11 }],
    ],
    [
      "negative hit points",
      { hitPoints: { current: -1, max: 0, temporary: -1 } },
      ["out_of_range", ["hitPoints", "current"], { of: "value", min: 0 }],
      ["out_of_range", ["hitPoints", "max"], { of: "value", min: 1 }],
      ["out_of_range", ["hitPoints", "temporary"], { of: "value", min: 0 }],
    ],
    [
      "a creature down with hit points left",
      { markers: [down] },
      ["out_of_range", ["hitPoints", "current"], { of: "value", max: 0 }],
    ],
    [
      "values out of range",
      { armorClass: 1e300, speed: -1, darkvision: 1_001 },
      ["out_of_range", ["armorClass"], { of: "value", max: 100 }],
      ["out_of_range", ["speed"], { of: "value", min: 0 }],
      ["out_of_range", ["darkvision"], { of: "value", max: 1_000 }],
    ],
    [
      "an active appearance that does not exist",
      { activeAppearanceId: "a3" },
      ["unknown_reference", ["activeAppearanceId"], { id: "a3" }],
    ],
    [
      "a default appearance that does not exist",
      { defaultAppearanceId: "a3" },
      ["unknown_reference", ["defaultAppearanceId"], { id: "a3" }],
    ],
    [
      "no active appearance",
      { activeAppearanceId: undefined },
      ["missing_field", ["activeAppearanceId"], {}],
    ],
    [
      "no appearances",
      { appearances: [] },
      ["out_of_range", ["appearances"], { of: "count", min: 1 }],
    ],
    [
      "an appearance twice",
      { appearances: [appearance, appearance] },
      ["duplicate_id", ["appearances", 1, "id"], { id: "a1" }],
    ],
    [
      "an image given as an address, and a size of 0",
      { appearances: [{ ...appearance, imageId: "https://example.com/a.png", size: 0 }] },
      ["bad_id", ["appearances", 0, "imageId"], {}],
      ["out_of_range", ["appearances", 0, "size"], { of: "value", min: 0.25 }],
    ],
    [
      "more uses than the maximum",
      { quickCards: [{ ...card, uses: { remaining: 3, max: 2, recovery: "long_rest" } }] },
      ["out_of_range", ["quickCards", 0, "uses", "remaining"], { of: "value", max: 2 }],
    ],
    [
      "another recovery",
      { quickCards: [{ ...card, uses: { remaining: 1, max: 1, recovery: "dawn" } }] },
      [
        "invalid_value",
        ["quickCards", 0, "uses", "recovery"],
        { allowed: ["short_rest", "long_rest"] },
      ],
    ],
    [
      "a card twice",
      { quickCards: [card, card] },
      ["duplicate_id", ["quickCards", 1, "id"], { id: "q1" }],
    ],
  ]);

  test.each(["javascript:alert(1)", "data:text/html,x", "ftp://example.com", "//example.com", "x"])(
    "rejects the link %s",
    (link) => {
      const input = { ...valid.monster, quickCards: [{ ...card, link }] };
      expect(parseEntity(creatureSchema, input)).toMatchObject({
        errors: [{ code: "bad_link", path: ["quickCards", 0, "link"] }],
      });
    },
  );

  test("a link is always absolute", () => {
    const input = { ...valid.monster, quickCards: [{ ...card, link: "http:example.com" }] };
    expect(parseValid(creatureSchema, input).quickCards[0]?.link).toBe("http://example.com/");
  });

  test("adding and switching an appearance leaves the rest of the creature valid and unchanged", () => {
    const before = parseValid(creatureSchema, valid.character);
    const added = { ...before.appearances[0], id: "a3", size: 4 };
    const after = parseValid(creatureSchema, {
      ...before,
      appearances: [...before.appearances, added],
      activeAppearanceId: "a3",
    });
    const changed = ["appearances", "activeAppearanceId"];
    expect(without(after, ...changed)).toEqual(without(before, ...changed));
  });
});

test("a creature stored before it had a size takes one square, and a picture is optional", () => {
  const old = { ...valid.monster, size: undefined };
  const appearances = [{ id: "a1", name: "Spring" }];
  const ids = { defaultAppearanceId: "a1", activeAppearanceId: "a1" };
  expect(parseEntity(creatureSchema, { ...old, ...ids, appearances })).toMatchObject({
    ok: true,
    entity: { size: 1, appearances },
  });
  expect(parseEntity(creatureSchema, { ...old, size: 0 }).ok).toBe(false);
});

describe("monster template", () => {
  rejects(monsterTemplateSchema, valid.template, [
    [
      "the state of a single monster",
      { activeAppearanceId: "a1", markers: [] },
      ["unknown_key", ["activeAppearanceId"], { key: "activeAppearanceId" }],
      ["unknown_key", ["markers"], { key: "markers" }],
    ],
    [
      "a default appearance that does not exist",
      { defaultAppearanceId: "a3" },
      ["unknown_reference", ["defaultAppearanceId"], { id: "a3" }],
    ],
    [
      "no hit points",
      { maxHitPoints: 0 },
      ["out_of_range", ["maxHitPoints"], { of: "value", min: 1 }],
    ],
  ]);
});

describe("token", () => {
  rejects(tokenSchema, valid.token, [
    ["no hidden flag", { hidden: undefined }, ["missing_field", ["hidden"], {}]],
    ["a size of 0", { size: 0 }, ["out_of_range", ["size"], { of: "value", min: 0.25 }]],
    [
      "a user twice",
      { controlledBy: ["u1", "u1"] },
      ["duplicate_id", ["controlledBy", 1], { id: "u1" }],
    ],
    [
      "what belongs to the creature",
      { hitPoints: 3 },
      ["unknown_key", ["hitPoints"], { key: "hitPoints" }],
    ],
  ]);
});

describe("scene", () => {
  const [effect] = valid.effects;
  const line = (x: number) => [
    [0, 0],
    [x, 0],
  ];

  rejects(sceneSchema, valid.scene, [
    [
      "another ambient light",
      { ambientLight: "dawn" },
      ["invalid_value", ["ambientLight"], { allowed: ["day", "twilight", "night"] }],
    ],
    [
      "an image path",
      { image: { ...valid.scene.image, fileId: "maps/mill.png" } },
      ["bad_id", ["image", "fileId"], {}],
    ],
    [
      "an image without a size, whose points are not checked",
      { image: { ...valid.scene.image, width: 0 } },
      ["out_of_range", ["image", "width"], { of: "value", min: 1 }],
    ],
    [
      "an id used in two lists",
      { effects: [{ ...effect, id: "w1" }] },
      ["duplicate_id", ["effects", 0, "id"], { id: "w1" }],
    ],
    [
      "a wall outside the image",
      { walls: [{ id: "w1", points: line(101) }] },
      ["point_outside_image", ["walls", 0, "points", 1], { width: 100, height: 80 }],
    ],
    [
      "too many points",
      {
        walls: Array.from({ length: 11 }, (_, wall) => ({
          id: `many${wall}`,
          points: Array.from({ length: 5_000 }, (_, index) => [index % 100, 1]),
        })),
      },
      ["out_of_range", [], { of: "total_points", max: 50_000 }],
    ],
  ]);

  test.each(Object.entries(validFiles))("accepts the geometry of %s", (_, file) => {
    const result = parseVttScene(file);
    if (!result.ok) throw new Error("The file must be valid");
    const { image, grid, walls, openings, lights, zones } = result.scene;
    const scene = { ...valid.scene, grid, walls, openings, lights, zones, effects: [] };
    parseValid(sceneSchema, { ...scene, image: { ...image, fileId: "f3" } });
  });
});

describe("effect", () => {
  const [area, animation] = valid.effects;
  rejects(effectSchema, area ?? {}, [
    [
      "another type",
      { type: "damage" },
      ["invalid_value", ["type"], { allowed: ["area", "animation", "light", "visibility"] }],
    ],
    [
      "another shape",
      { shape: { type: "sphere" } },
      ["invalid_value", ["shape", "type"], { allowed: ["cone", "circle", "line", "cube"] }],
    ],
    [
      "the sizes of another shape",
      { shape: { type: "cube", side: 1, radius: 1 } },
      ["unknown_key", ["shape", "radius"], { key: "radius" }],
    ],
    [
      "sizes out of range",
      { shape: { type: "cone", length: 0, direction: 361 } },
      ["out_of_range", ["shape", "length"], { of: "value", min: 0.5 }],
      ["out_of_range", ["shape", "direction"], { of: "value", max: 360 }],
    ],
    ["no duration", { duration: undefined }, ["missing_field", ["duration"], {}]],
    [
      "rounds without a number",
      { duration: { type: "rounds" } },
      ["missing_field", ["duration", "roundsLeft"], {}],
    ],
    ["a bad color", { color: "red" }, ["bad_color", ["color"], {}]],
  ]);
  rejects(effectSchema, animation ?? {}, [
    [
      "a video given as an address",
      { source: { type: "video", fileId: "https://example.com/fire.webm" } },
      ["bad_id", ["source", "fileId"], {}],
    ],
  ]);
});

describe("session", () => {
  rejects(sessionSchema, valid.session, [
    [
      "a turn that is not in the initiative",
      { turn: { round: 1, creatureId: "k9" } },
      ["unknown_reference", ["turn", "creatureId"], { id: "k9" }],
    ],
    [
      "a turn without an initiative",
      { initiative: [] },
      ["unknown_reference", ["turn", "creatureId"], { id: "k1" }],
    ],
    [
      "a combatant without a result, not even null",
      { initiative: [{ creatureId: "k1" }] },
      ["missing_field", ["initiative", 0, "result"], {}],
    ],
    [
      "round 0",
      { turn: { round: 0, creatureId: "k1" } },
      ["out_of_range", ["turn", "round"], { of: "value", min: 1 }],
    ],
    [
      "a creature twice",
      { initiative: [...valid.session.initiative, { creatureId: "k1", result: 3 }] },
      ["duplicate_id", ["initiative", 2, "creatureId"], { id: "k1" }],
    ],
    [
      "another vision mode",
      { visionMode: "blind" },
      [
        "invalid_value",
        ["visionMode"],
        { allowed: ["everything", "party", "active_only", "active_highlighted", "frozen"] },
      ],
    ],
    [
      "no language",
      { playersScreenLanguage: undefined },
      ["missing_field", ["playersScreenLanguage"], {}],
    ],
    ["no curtain", { curtain: undefined }, ["missing_field", ["curtain"], {}]],
  ]);
});

describe("exploration", () => {
  rejects(explorationSchema, valid.exploration, [
    [
      "a mask of another size",
      { seen: "/8AAAAA=" },
      ["out_of_range", ["seen"], { of: "length", min: 4, max: 4 }],
    ],
    ["a mask with a byte too many", { seen: "/8AA" }, ["bad_encoding", ["seen"], {}]],
    ["a mask that is not base64", { seen: "/8A?" }, ["bad_encoding", ["seen"], {}]],
    [
      "more columns than cells",
      { columns: 1e300 },
      ["out_of_range", ["columns"], { of: "value", max: 1_048_576 }],
    ],
    [
      "too many cells",
      { columns: 1_024, rows: 1_025 },
      ["out_of_range", ["rows"], { of: "value", max: 1_024 }],
    ],
  ]);

  test("accepts the largest mask", () => {
    const seen = Buffer.alloc(1_024 * 128, 0xff).toString("base64");
    parseValid(explorationSchema, { ...valid.exploration, columns: 1_024, rows: 1_024, seen });
  });
});

test.each([null, [], "x", undefined, 1])("rejects %j as an entity", (input) => {
  const schemas: z.ZodType[] = [creatureSchema, sceneSchema, userSchema, effectSchema];
  for (const schema of schemas) {
    expect(parseEntity(schema, input)).toMatchObject({ ok: false, errors: [{ path: [] }] });
  }
});

test("reports at most 100 errors", () => {
  const points = Array.from({ length: 5_000 }, (_, index) => [101 + index, 0]);
  const walls = [{ id: "w", points }];
  const result = parseEntity(sceneSchema, { ...valid.scene, walls });
  expect(result).toMatchObject({ ok: false, truncated: true });
  expect(!result.ok && result.errors).toHaveLength(100);
});

test("a session and an exploration stored before phase 4 are still valid", () => {
  const session = without(valid.session, "knownCreatureIds", "preparedSceneId");
  expect(parseValid(sessionSchema, session)).toEqual({ ...session, knownCreatureIds: [] });
  const fog = { covered: "AAA=", revealed: "/8A=" };
  expect(parseValid(explorationSchema, { ...valid.exploration, ...fog })).toMatchObject(fog);
});

test("whose turns a marker counts needs how many", () => {
  const marker = { type: "dead", visibility: "everyone", turnOf: "k2" };
  const input = { ...valid.monster, markers: [marker] };
  expect(parseEntity(creatureSchema, input)).toMatchObject({
    errors: [{ code: "missing_field", path: ["markers", 0, "roundsLeft"] }],
  });
});

test("a scene and a session stored before they had an order and a framing are still valid", () => {
  const scene = without(valid.scene, "order");
  expect(parseValid(sceneSchema, scene)).toEqual(scene);
  const session = without(valid.session, "framing");
  expect(parseValid(sessionSchema, session)).toEqual(session);
});
