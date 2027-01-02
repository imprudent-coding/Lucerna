import { expect, test } from "vitest";
import {
  conditionSchema,
  contributesToPartyView,
  creatureSchema,
  isIncapacitated,
  parseCommand,
  parseEntity,
  type Condition,
  type StatusMarker,
} from "../src/index.ts";
import { monster } from "./entity-fixtures.ts";

const visibility = "everyone";
const condition = (name: Condition): StatusMarker => ({
  type: "condition",
  condition: name,
  visibility,
});
const down = (successes: number, failures: number) => ({
  type: "down",
  deathSaves: { successes, failures },
  visibility,
});
const custom = { type: "custom", id: "m1", name: "Marked", color: "#aa0000", visibility };

const parse = (...markers: object[]) =>
  parseEntity(creatureSchema, { ...monster, hitPoints: { current: 0, max: 1 }, markers });

test("there are fourteen conditions, and a creature can have them all", () => {
  expect(conditionSchema.options).toHaveLength(14);
  expect(parse(...conditionSchema.options.map(condition)).ok).toBe(true);
});

test.each([1, 2, 3, 4, 5, 6])("accepts exhaustion %i", (level) => {
  expect(parse({ type: "exhaustion", level, visibility }).ok).toBe(true);
});

test.each<[string, object[], object]>([
  [
    "exhaustion 0",
    [{ type: "exhaustion", level: 0, visibility }],
    { code: "out_of_range", path: ["markers", 0, "level"], params: { of: "value", min: 1 } },
  ],
  [
    "exhaustion 7",
    [{ type: "exhaustion", level: 7, visibility }],
    { code: "out_of_range", path: ["markers", 0, "level"], params: { of: "value", max: 6 } },
  ],
  [
    "exhaustion 1.5",
    [{ type: "exhaustion", level: 1.5, visibility }],
    { code: "wrong_type", path: ["markers", 0, "level"], params: { expected: "integer" } },
  ],
  [
    "exhaustion twice",
    [
      { type: "exhaustion", level: 1, visibility },
      { type: "exhaustion", level: 2, visibility },
    ],
    { code: "duplicate_marker", path: ["markers", 1], params: { slot: "exhaustion" } },
  ],
  [
    "the same condition twice, even with another visibility",
    [condition("prone"), { ...condition("prone"), visibility: "gm_only" }],
    { code: "duplicate_marker", path: ["markers", 1], params: { slot: "prone" } },
  ],
  [
    "two vital states",
    [
      { type: "stable", visibility },
      { type: "dead", visibility },
    ],
    { code: "duplicate_marker", path: ["markers", 1], params: { slot: "vital_state" } },
  ],
  [
    "four successes",
    [down(4, 0)],
    {
      code: "out_of_range",
      path: ["markers", 0, "deathSaves", "successes"],
      params: { of: "value", max: 3 },
    },
  ],
  [
    "four failures",
    [down(0, 4)],
    {
      code: "out_of_range",
      path: ["markers", 0, "deathSaves", "failures"],
      params: { of: "value", max: 3 },
    },
  ],
  [
    "death saves of a stable creature",
    [{ ...down(1, 1), type: "stable" }],
    {
      code: "unknown_key",
      path: ["markers", 0, "deathSaves"],
      params: { key: "deathSaves" },
    },
  ],
  [
    "a custom marker twice",
    [custom, custom],
    { code: "duplicate_id", path: ["markers", 1, "id"], params: { id: "m1" } },
  ],
  [
    "a custom marker with a bad color",
    [{ ...custom, color: "red" }],
    { code: "bad_color", path: ["markers", 0, "color"], params: {} },
  ],
  [
    "no visibility",
    [{ type: "concentration" }],
    { code: "missing_field", path: ["markers", 0, "visibility"], params: {} },
  ],
  [
    "a negative duration",
    [{ type: "concentration", visibility, roundsLeft: -1 }],
    { code: "out_of_range", path: ["markers", 0, "roundsLeft"], params: { of: "value", min: 0 } },
  ],
])("rejects %s", (_, markers, error) => {
  expect(parse(...markers)).toEqual({ ok: false, errors: [error], truncated: false });
});

test("a dead creature can have hit points left", () => {
  const markers = [{ type: "dead", visibility }];
  expect(parseEntity(creatureSchema, { ...monster, markers }).ok).toBe(true);
});

test("derives who is incapacitated and who does not see for the party", () => {
  const having = (check: (markers: StatusMarker[]) => boolean) =>
    conditionSchema.options.filter((name) => check([condition("prone"), condition(name)]));

  expect(having(isIncapacitated)).toEqual([
    "incapacitated",
    "paralyzed",
    "petrified",
    "stunned",
    "unconscious",
  ]);
  expect(having((markers) => !contributesToPartyView(markers))).toEqual(["blinded", "unconscious"]);
  expect(isIncapacitated([])).toBe(false);
  expect(contributesToPartyView([])).toBe(true);
  const vital = (type: "stable" | "dead"): StatusMarker => ({ type, visibility });
  expect(contributesToPartyView([condition("prone"), vital("dead")])).toBe(false);
  expect(contributesToPartyView([vital("stable")])).toBe(true);
});

test("a command cannot say that a creature is unconscious because it fell", () => {
  const marker = { ...condition("unconscious"), fromFall: true };
  expect(parse(marker).ok).toBe(true);
  expect(parse({ ...marker, fromFall: false }).ok).toBe(false);
  const command = { type: "add_marker", requestId: "r1", creatureIds: ["k1"] };
  expect(parseCommand({ ...command, marker: condition("unconscious") }).ok).toBe(true);
  expect(parseCommand({ ...command, marker }).ok).toBe(false);
});

test("a duration can count at the start of a turn", () => {
  const marker = { ...condition("prone"), roundsLeft: 1, countsAt: "start" };
  expect(parse(marker).ok).toBe(true);
  expect(parse({ ...condition("prone"), countsAt: "start" }).ok).toBe(false);
  expect(parse({ ...marker, countsAt: "middle" }).ok).toBe(false);
});

test("the limit is on the custom markers, and all the others fit too", () => {
  const customs = (count: number) =>
    Array.from({ length: count }, (_, index) => ({ ...custom, id: `m${index}` }));
  const others = [
    ...conditionSchema.options.map(condition),
    { type: "exhaustion", level: 1, visibility },
    { type: "concentration", visibility },
    down(0, 0),
  ];
  expect(parse(...customs(100), ...others).ok).toBe(true);
  expect(parse(...customs(101)).ok).toBe(false);
});
