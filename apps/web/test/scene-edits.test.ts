import type { Point, Scene, TableState } from "@lucerna/schema";
import { addWall, applyCommand, deleteElements, moveCorner } from "@lucerna/table";
import { expect, test, vi } from "vitest";
import type { CommandInput, GmTable } from "../src/backend/backend.ts";
import { createSampleData } from "../src/backend/sample.ts";
import { MAX_EDIT_BYTES, SceneEdits, showEdits } from "../src/gm/editor/scene-edits.ts";

type Answer = Awaited<ReturnType<GmTable["send"]>>;

/** A table whose server answers when the test says so. */
async function start() {
  const data = await createSampleData(() => Promise.resolve(new Blob()));
  const first = data.tables[0];
  const scene = first?.scenes[0];
  if (!first || !scene) throw new Error("There is no scene");
  const empty = { ...scene, walls: [], openings: [], lights: [], zones: [] };
  let server: TableState = { ...first, scene: empty, scenes: [empty] };
  let connection: "connected" | "reconnecting" = "connected";
  const listeners = new Set<() => void>();
  const waiting: { command: CommandInput; resolve: (answer: Answer) => void }[] = [];
  const context = { newId: () => "x", findImage: () => undefined };
  const run = (command: CommandInput): Answer => {
    const result = applyCommand(server, { ...command, requestId: "r" }, context);
    if (!result.ok) return result;
    server = result.state;
    return { ok: true, value: { createdIds: [] } };
  };
  const tell = vi.fn();
  const edits = new SceneEdits(
    {
      getSnapshot: () => ({ connection, content: server, error: null }),
      subscribe: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      send: (command) => new Promise((resolve) => waiting.push({ command, resolve })),
    },
    tell,
  );
  const shown = (): Scene => {
    const saved = server.scenes[0];
    if (!saved) throw new Error("There is no scene");
    return showEdits(server, saved, edits.getSnapshot().pending);
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve));
  return {
    edits,
    tell,
    shown,
    saved: () => server.scenes[0],
    waiting,
    runElsewhere: run,
    answer: async () => {
      for (const { command, resolve } of waiting.splice(0)) resolve(run(command));
      await settle();
    },
    /** The server did the first ones, and no answer arrived. */
    lose: async (done: number) => {
      const lost = waiting.splice(0);
      for (const { command } of lost.slice(0, done)) run(command);
      connection = "reconnecting";
      for (const { resolve } of lost) resolve({ ok: false, error: { code: "connection_lost", params: {} } }); // prettier-ignore
      await settle();
    },
    reconnect: () => {
      connection = "connected";
      for (const listener of [...listeners]) listener();
    },
    disconnect: () => void (connection = "reconnecting"),
  };
}

const A: Point[] = [[0, 0], [100, 0]]; // prettier-ignore
const B: Point[] = [[100, 0], [100, 100]]; // prettier-ignore
const idsOf = (scene: Scene | undefined) => scene?.walls.map(({ id }) => id);

test("edits are on the screen at once, one on the other, and stay after the answers", async () => {
  const { edits, shown, saved, answer } = await start();
  const before = shown();
  edits.commit(before, addWall(before, A, "a"));
  edits.commit(shown(), addWall(shown(), B, "b"));
  edits.commit(shown(), moveCorner(shown(), [100, 0], [120, 10]));
  const expected = shown();
  expect(expected.walls.map(({ points }) => points)).toEqual([[[0, 0], [120, 10]], [[120, 10], [100, 100]]]); // prettier-ignore
  expect(saved()?.walls).toEqual([]);
  await answer();
  expect(shown()).toBe(saved());
  expect(shown()).toEqual(expected);
  // Also faster than the answers.
  while (edits.undo(shown()));
  expect(shown().walls).toEqual([]);
  while (edits.redo(shown()));
  expect(shown()).toEqual(expected);
  await answer();
  expect(saved()).toEqual(expected);
});

test("what does not change anything is not sent", async () => {
  const { edits, shown, waiting } = await start();
  expect(edits.commit(shown(), shown())).toBe("unchanged");
  expect(edits.undo(shown())).toBe(false);
  expect(waiting).toEqual([]);
});

test("an undo refused because of another window is told, and does not stop those before", async () => {
  const { edits, shown, saved, answer, runElsewhere, tell } = await start();
  edits.commit(shown(), addWall(shown(), A, "a"));
  edits.commit(shown(), addWall(shown(), B, "b"));
  await answer();
  const other = new SceneEdits(
    {
      getSnapshot: () => ({ connection: "connected", content: null, error: null }),
      subscribe: () => () => undefined,
      send: (command) => Promise.resolve(runElsewhere(command)),
    },
    tell,
  );
  other.commit(shown(), moveCorner(shown(), [100, 100], [300, 300]));
  edits.undo(shown());
  await answer();
  expect(tell).toHaveBeenCalledExactlyOnceWith({
    code: "not_applicable",
    params: { reason: "changed_elsewhere", id: "b" },
  });
  expect(idsOf(saved())).toEqual(["a", "b"]);
  edits.undo(shown());
  await answer();
  expect(idsOf(saved())).toEqual(["b"]);
  expect(edits.historyOf(shown()).done).toEqual([]);
});

test("an edit of a scene deleted in another window is not sent, or its refusal is not told", async () => {
  const { edits, shown, answer, waiting, runElsewhere, tell } = await start();
  const scene = shown();
  edits.commit(scene, addWall(scene, A, "a"));
  runElsewhere({ type: "delete_scene", sceneId: scene.id });
  await answer();
  expect(edits.commit(scene, addWall(scene, B, "b"))).toBe("refused");
  expect(waiting).toEqual([]);
  expect(tell).not.toHaveBeenCalled();
});

test("without a connection nothing changes, and it is told", async () => {
  const { edits, shown, waiting, disconnect, tell } = await start();
  disconnect();
  expect(edits.commit(shown(), addWall(shown(), A, "a"))).toBe("refused");
  expect([shown().walls, waiting]).toEqual([[], []]);
  expect(tell).toHaveBeenCalledExactlyOnceWith({ code: "connection_lost", params: {} });
});

test.each([0, 1, 2])("after a lost connection, %i of 2 edits had been done", async (done) => {
  const { edits, shown, lose, reconnect, tell } = await start();
  edits.commit(shown(), addWall(shown(), A, "a"));
  edits.commit(shown(), addWall(shown(), B, "b"));
  await lose(done);
  expect(tell).not.toHaveBeenCalled();
  reconnect();
  expect(idsOf(shown())).toEqual(["a", "b"].slice(0, done));
  expect(edits.historyOf(shown()).done).toHaveLength(done);
  expect(tell).toHaveBeenCalledTimes(done === 2 ? 0 : 1);
});

test("an undo whose answer was lost can be repeated only if it was not done", async () => {
  const { edits, shown, answer, lose, reconnect } = await start();
  edits.commit(shown(), addWall(shown(), A, "a"));
  await answer();
  edits.undo(shown());
  await lose(0);
  reconnect();
  expect(idsOf(shown())).toEqual(["a"]);
  const { done, undone } = edits.historyOf(shown());
  expect([done.length, undone.length]).toEqual([1, 0]);
});

test("a message that would close the connection is never sent, undo included", async () => {
  const { edits, shown, answer, waiting, tell } = await start();
  const long = Array.from({ length: 4_000 }, (_, i): Point => [(i * 7.123456789) % 999, i / 7]);
  for (const id of ["a", "b", "c"]) {
    edits.commit(shown(), addWall(shown(), long, id));
    await answer();
  }
  expect(idsOf(shown())).toEqual(["a", "b", "c"]);
  // Deleting is a short message, but taking it back would not be.
  const all = new Set(["a", "b", "c"]);
  expect(edits.commit(shown(), deleteElements(shown(), all))).toBe("refused");
  expect(tell).toHaveBeenCalledExactlyOnceWith("too_large");
  expect(waiting).toEqual([]);
  expect(MAX_EDIT_BYTES).toBeLessThan(256 * 1024);
});
