import { expect, test } from "vitest";
import { applyCommand } from "@lucerna/table";
import { tableState } from "../../../packages/table/test/fixtures.ts";
import { DraftPreview, type PaintFog } from "../src/gm/vision/fog.ts";

test("a stroke drawn piece by piece is the one that the server makes of it", () => {
  const state = tableState();
  const [scene] = state.scenes;
  if (!scene) throw new Error("There is no scene");
  const points = Array.from({ length: 60 }, (_, i): [number, number] => [20 + i * 9, 200 + 150 * Math.sin(i / 5)]); // prettier-ignore
  const upTo = (count: number): PaintFog => ({
    ...{ type: "paint_fog", sceneId: scene.id, action: "cover" },
    shape: { type: "brush", points: points.slice(0, count), radius: 25 },
  });
  const preview = new DraftPreview();
  const base = state.explorations.find(({ sceneId }) => sceneId === scene.id);
  const stroke = {};
  let drawn = base;
  for (let count = 1; count <= points.length; count += 7)
    drawn = preview.update(state, scene, base, { stroke, command: upTo(count) });
  drawn = preview.update(state, scene, base, { stroke, command: upTo(points.length) });

  const context = { newId: () => "x", findImage: () => undefined, history: { revision: 1, readLast: () => [] } }; // prettier-ignore
  const result = applyCommand(state, { ...upTo(points.length), requestId: "r" }, context);
  if (!result.ok) throw new Error("It was refused");
  const saved = result.state.explorations.find(({ sceneId }) => sceneId === scene.id);
  expect(drawn?.covered).toBeDefined();
  expect(drawn?.covered).toBe(saved?.covered);
  // Another stroke starts again.
  const again = preview.update(state, scene, base, { stroke: {}, command: upTo(1) });
  expect(again?.covered).not.toBe(saved?.covered);
});
