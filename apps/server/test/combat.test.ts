import { MAX_UNDO_LENGTH, MAX_UNDO_STEPS, type Creature, type StatusMarker } from "@lucerna/schema";
import { expect, onTestFinished, test, vi } from "vitest";
import { find, SECRET } from "../../../packages/table/test/fixtures.ts";
import type { Database } from "../src/database.ts";
import { loadTableState, readLastSteps, saveChanges } from "../src/storage/index.ts";
import { start } from "./helpers.ts";
import { dump } from "./storage-fixtures.ts";
import { openGm, openPlayers, startWithTables, type GmWindow } from "./table-fixtures.ts";

const accepted = { type: "accepted" };
const refused = (reason: string) => ({ error: { code: "not_applicable", params: { reason } } });

async function run(gm: GmWindow, type: string, fields: object = {}): Promise<readonly string[]> {
  const answer = await gm.run(type, fields);
  if (answer.type !== "accepted") throw new Error(`${type}: ${JSON.stringify(answer.error)}`);
  return answer.createdIds;
}
const nextTurn = (gm: GmWindow) => run(gm, "next_turn", { from: gm.state.session.turn });
const creatureOf = (gm: GmWindow, id: string): Creature => find(gm.state.creatures, id);
const typesOf = ({ markers }: Creature) =>
  markers.map((marker: StatusMarker) => marker.type === "condition" ? marker.condition : marker.type).sort(); // prettier-ignore

/** What no message to the players can have. */
const PRIVATE =
  /hitPoints|temporary|deathSaves|failures|roundsLeft|turnOf|addedInTurn|fromFall|lastStep|expired|quickCards|gm_only/;

test("a whole fight, with a restart in the middle and two windows", async () => {
  const { port, database, cookie, ada, dataDir, ...old } = await startWithTables();
  const first = await openGm(port, cookie);
  const second = await openGm(port, cookie);
  const players = await openPlayers(port);
  const seen: string[] = players.texts;

  // Five characters and eight monsters, the last one hidden.
  await run(first, "end_combat");
  const looks = [{ name: "Usual", imageId: "look-1" }, { name: "Raging", imageId: "look-2" }]; // prettier-ignore
  const heroes: string[] = [];
  for (const name of ["Ash", "Bryn", "Cole", "Dara", "Edda"]) {
    const fields = { kind: "character", name, gmNotes: SECRET, armorClass: 14, speed: 6, maxHitPoints: 20, appearances: looks }; // prettier-ignore
    heroes.push(...(await run(first, "create_creature", fields)));
  }
  const template = { name: "Bandit", armorClass: 12, speed: 6, maxHitPoints: 11, appearances: looks }; // prettier-ignore
  const [templateId] = await run(first, "create_monster_template", template);
  const card = { name: `${SECRET} net`, text: `${SECRET} text`, uses: { max: 1, recovery: "short_rest" } }; // prettier-ignore
  await run(first, "add_quick_card", { owner: { kind: "monster_template", id: templateId }, card });
  const bandits = [...(await run(first, "create_monsters_from_template", { templateId, count: 8 }))]; // prettier-ignore
  const hiddenId = bandits[7] ?? "";
  await run(first, "edit_creature", {
    creatureId: hiddenId,
    changes: { name: `${SECRET} bandit` },
  });
  const all = [...heroes, ...bandits];
  await run(first, "place_tokens", {
    sceneId: "s1",
    tokens: all.map((creatureId, index) => ({
      creatureId,
      position: [20 * index, 50],
      size: 1,
      hidden: creatureId === hiddenId,
    })),
  });

  // The characters act at 30, 28 and so on, each followed by a monster.
  const results = all.map((creatureId, index) => ({
    creatureId,
    result: index < 5 ? 30 - 2 * index : 29 - 2 * (index - 5),
  }));
  await run(first, "add_combatants", { combatants: results });
  await run(first, "start_combat");
  expect(first.state.session.turn).toEqual({ round: 1, creatureId: heroes[0] });
  await second.settle();
  const from = second.state.session.turn;
  // Both windows pass the turn at the same moment.
  const answers = await Promise.all([first.run("next_turn", { from }), second.run("next_turn", { from })]); // prettier-ignore
  expect(answers.map(({ type }) => type).sort()).toEqual(["accepted", "rejected"]);
  expect(answers.find(({ type }) => type === "rejected")).toMatchObject(refused("changed_elsewhere")); // prettier-ignore
  expect(first.state.session.turn).toEqual({ round: 1, creatureId: bandits[0] });

  // A monster uses its card and brings a character to 0, which loses its concentration.
  const cardId = creatureOf(first, bandits[0] ?? "").quickCards[0]?.id;
  await run(first, "set_quick_card_uses", { creatureId: bandits[0], cardId, remaining: 0 });
  const concentration = { type: "concentration", visibility: "gm_only" };
  await run(first, "add_marker", { creatureIds: [heroes[1]], marker: concentration });
  await run(first, "apply_damage", { creatureIds: [heroes[1]], amount: 24 });
  expect(typesOf(creatureOf(first, heroes[1] ?? ""))).toEqual(["down", "prone", "unconscious"]);
  const poison = { type: "condition", condition: "poisoned", visibility: "gm_only", roundsLeft: 1 };
  await run(second, "add_marker", { creatureIds: [heroes[2], bandits[2]], marker: { ...poison, turnOf: heroes[1] } }); // prettier-ignore
  await nextTurn(first);
  await run(first, "set_death_saves", { creatureId: heroes[1], successes: 0, failures: 1 });

  // Everything is there after a restart: also what can be undone, and the marker to count.
  await second.settle();
  const before = first.state;
  expect(second.state).toEqual(before);
  await old.close();
  const server = await start({ dataDir });
  const gm = await openGm(server.port, cookie);
  const again = await openPlayers(server.port);
  expect(gm.state).toEqual(before);
  await run(gm, "undo", { stepId: gm.state.lastStep?.id });
  expect(creatureOf(gm, heroes[1] ?? "").markers).toContainEqual(
    expect.objectContaining({ type: "down", deathSaves: { successes: 0, failures: 0 } }),
  );
  await nextTurn(gm);
  expect(gm.state.lastStep?.expired.map(({ creatureId }) => creatureId)).toEqual([heroes[2], bandits[2]]); // prettier-ignore

  // Healed, and with another appearance.
  await run(gm, "apply_healing", { creatureIds: [heroes[1]], amount: 6 });
  expect(typesOf(creatureOf(gm, heroes[1] ?? ""))).toEqual(["prone"]);
  const appearanceId = creatureOf(gm, heroes[0] ?? "").appearances[1]?.id;
  await run(gm, "set_active_appearance", { creatureId: heroes[0], appearanceId });

  // An area hits the visible monsters, and the others die one by one, in and out of their turn.
  await run(gm, "apply_damage", { creatureIds: bandits.slice(0, 7), amount: 6 });
  for (const [index, id] of bandits.entries()) {
    if (index % 2 === 0) await nextTurn(gm);
    await run(gm, "apply_damage", { creatureIds: [id], amount: 11 });
    expect(typesOf(creatureOf(gm, id))).toContain("dead");
    if (index % 3 === 0) await run(gm, "remove_combatants", { creatureIds: [id] });
    if (index === 5) await run(gm, "delete_creature", { creatureId: id });
  }
  const rounds = gm.state.session.turn?.round ?? 0;
  while (gm.state.session.turn?.round === rounds) await nextTurn(gm);
  await run(gm, "end_combat");
  await run(gm, "take_rest", { creatureIds: heroes, rest: "long_rest" });
  for (const id of heroes) expect(creatureOf(gm, id).hitPoints.current).toBe(20);

  const stored = loadTableState(database, ada);
  expect({ revision: gm.revision, state: gm.state }).toEqual(stored);
  await again.settle();
  const text = [...seen, ...again.texts].join("\n");
  expect(text).toContain("Bandit 1");
  expect(text).toContain('"down"');
  expect(text).not.toMatch(PRIVATE);
  for (const secret of [SECRET, hiddenId, "poisoned", "concentration"]) {
    expect(text).not.toContain(secret);
  }
});

test("a change that the players cannot see sends them nothing", async () => {
  const { port, cookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const players = await openPlayers(port);
  await run(gm, "apply_damage", { creatureIds: ["hero", "guard"], amount: 3 });
  await run(gm, "set_temporary_hit_points", { creatureIds: ["hero"], amount: 3 });
  const marker = { type: "condition", condition: "blinded", visibility: "gm_only", roundsLeft: 2 };
  await run(gm, "add_marker", { creatureIds: ["guard"], marker });
  await run(gm, "apply_damage", { creatureIds: ["boss"], amount: 99 });
  const owner = { kind: "creature", id: "hero" };
  await run(gm, "add_quick_card", { owner, card: { name: "Card" } });
  await run(gm, "take_rest", { creatureIds: ["hero"], rest: "short_rest" });
  await run(gm, "undo", { stepId: gm.state.lastStep?.id });
  await players.settle();
  expect(players.views()).toHaveLength(1);
});

test("two windows that undo the same step undo it once", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const [first, second] = [await openGm(port, cookie), await openGm(port, cookie)];
  await run(first, "apply_damage", { creatureIds: ["hero"], amount: 1 });
  await run(first, "apply_damage", { creatureIds: ["hero"], amount: 5 });
  await second.settle();
  const stepId = second.state.lastStep?.id;
  expect(stepId).toBe(first.revision);
  const answers = await Promise.all([first.run("undo", { stepId }), second.run("undo", { stepId })]); // prettier-ignore
  expect(answers[0]).toMatchObject(accepted);
  expect(answers[1]).toMatchObject(refused("changed_elsewhere"));
  await second.settle();
  for (const { state } of [first, second]) {
    expect(state).toEqual(loadTableState(database, ada).state);
    expect(find(state.creatures, "hero").hitPoints).toMatchObject({ current: 7, temporary: 1 });
  }
});

test("a command that is not saved leaves no step, and an undo that is not saved keeps it", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const gm = await openGm(port, cookie);
  const write = vi.spyOn(process.stderr, "write").mockReturnValue(true);
  onTestFinished(() => write.mockRestore());
  await run(gm, "apply_damage", { creatureIds: ["hero"], amount: 1 });
  const before = dump(database);
  // After the revision, which is written before the step.
  for (const event of ["INSERT", "DELETE"]) {
    database.exec(`CREATE TRIGGER fail_${event} AFTER ${event} ON undo_steps
      BEGIN SELECT RAISE(ABORT, 'the disk failed'); END`);
  }
  const failed = { error: { code: "internal_error" } };
  const { lastStep } = gm.state;
  expect(await gm.run("apply_damage", { creatureIds: ["hero"], amount: 1 })).toMatchObject(failed);
  expect(await gm.run("undo", { stepId: lastStep?.id })).toMatchObject(failed);
  expect(dump(database)).toEqual(before);
  database.exec("DROP TRIGGER fail_INSERT; DROP TRIGGER fail_DELETE");
  await run(gm, "undo", { stepId: lastStep?.id });
  expect(readLastSteps(database, ada, 1)).toEqual([]);
  expect(gm.state).not.toHaveProperty("lastStep");
});

test("the history keeps the last steps of each campaign", async () => {
  const { port, database, cookie, bobCookie, ada, bob } = await startWithTables();
  const gm = await openGm(port, cookie);
  const other = await openGm(port, bobCookie, "bob-c1");
  await run(other, "apply_damage", { creatureIds: ["bob-hero"], amount: 1 });
  for (let i = 0; i < MAX_UNDO_STEPS + 5; i++) {
    await run(gm, "set_temporary_hit_points", { creatureIds: ["guard"], amount: 10 + i });
  }
  expect(readLastSteps(database, ada, 1000)).toHaveLength(MAX_UNDO_STEPS);
  for (let i = 0; i < MAX_UNDO_STEPS; i++) await run(gm, "undo", { stepId: gm.state.lastStep?.id });
  expect(gm.state).not.toHaveProperty("lastStep");
  expect(find(gm.state.creatures, "guard").hitPoints.temporary).toBe(14);
  expect(readLastSteps(database, bob, 1000)).toHaveLength(1);
});

test("a general tip reaches the other campaigns of the same owner", async () => {
  const { port, cookie, bobCookie } = await startWithTables();
  const gm = await openGm(port, cookie);
  const response = await fetch(`http://127.0.0.1:${port}/api/campaigns`, {
    method: "POST",
    headers: { Cookie: cookie, Origin: `http://127.0.0.1:${port}` },
    body: JSON.stringify({ name: "Second" }),
  });
  const { campaign } = (await response.json()) as { campaign: { id: string } };
  const second = await openGm(port, cookie, campaign.id);
  const other = await openGm(port, bobCookie, "bob-c1");
  await run(gm, "add_tip", { tip: { scope: "general", text: "Share the light." } });
  await second.settle();
  await other.settle();
  expect(second.state.otherGeneralTips).toMatchObject([{ text: "Share the light." }]);
  expect(other.state.otherGeneralTips).toEqual([]);
});

/** Writes in the database what an older or damaged program could have left. */
const damage = (database: Database, id: number) =>
  database.prepare("UPDATE undo_steps SET data = json_remove(data, '$.before') WHERE id = ?").run(id); // prettier-ignore

test("a step that cannot be read ends the history, and stops nothing", async () => {
  const { port, database, cookie, ada } = await startWithTables();
  const lines: string[] = [];
  const write = vi.spyOn(process.stderr, "write").mockImplementation((line) => lines.push(String(line)) > 0); // prettier-ignore
  onTestFinished(() => write.mockRestore());
  const gm = await openGm(port, cookie);
  const hit = () => run(gm, "apply_damage", { creatureIds: ["guard"], amount: 1 });
  for (let i = 0; i < 3; i++) await hit();
  const last = gm.revision;
  const idsOf = () => database.prepare("SELECT id FROM undo_steps WHERE campaign_id = 'c1'").pluck().all(); // prettier-ignore

  // In the middle: the one above is undone, then there is nothing left.
  damage(database, last - 1);
  await run(gm, "undo", { stepId: last });
  expect(gm.state).not.toHaveProperty("lastStep");
  expect(idsOf()).toEqual([]);

  // The last one: the table opens without it, and a new step does not rest on it.
  await hit();
  await hit();
  damage(database, gm.revision);
  expect(loadTableState(database, ada).state).not.toHaveProperty("lastStep");
  await hit();
  expect(idsOf()).toEqual([gm.revision]);
  expect(lines.join()).toContain("undo_steps");
  expect(lines.join()).not.toContain(SECRET);
});

test("the history is also limited in length, and always keeps the last step", async () => {
  const { database, ada } = await startWithTables();
  const creatureIds = ["guard"];
  const add = (length: number) => {
    const { revision, state } = loadTableState(database, ada);
    const id = revision + 1;
    // Names of custom markers are the longest thing in a step.
    const markers = Array.from({ length: Math.ceil(length / 160) }, (_, index) => ({ creatureId: `k${index}`, marker: { type: "custom" as const, id: `m${index}`, name: "x".repeat(50), color: "#00aa00", visibility: "gm_only" as const } })); // prettier-ignore
    const before = { combat: { initiative: [] } };
    const added = { id, command: "next_turn" as const, creatureIds, expired: markers, before };
    saveChanges(database, ada, revision, { session: state.session }, { added });
    return JSON.stringify(added).length;
  };
  const length = add(1_000_000);
  for (let i = 0; i < 9; i++) add(1_000_000);
  expect(readLastSteps(database, ada, 100)).toHaveLength(Math.floor(MAX_UNDO_LENGTH / length));
  add(6_000_000);
  expect(readLastSteps(database, ada, 100)).toHaveLength(1);
});
