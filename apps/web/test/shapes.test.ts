import { expect, test } from "vitest";
import { INSTANCE_LENGTH, toInstances, type ShapeTools } from "../src/rendering/shape-instances.ts";
import { findShape, type MapShape } from "../src/rendering/shapes.ts";

const stroke = { color: "red", width: 2 };
const line = (id: string, y: number): MapShape => ({ id, kind: "line", points: [[0, y], [100, y]], stroke }); // prettier-ignore
const at = (scale: number, reach = 10) => ({ scale, reach });

test("finds the nearest line within a distance on the screen", () => {
  const walls = [line("a", 0), line("b", 20)];
  const hit = findShape(walls, [30, 14], at(1));
  expect(hit).toEqual({ shape: walls[1], distance: 5, position: [30, 20] });
  expect(findShape(walls, [30, 9], at(2))).toBeNull();
  expect(findShape(walls, [30, 9], at(1))?.shape.id).toBe("a");
  expect(findShape(walls, [110, 0], at(1))?.position).toEqual([100, 0]);
  expect(findShape(walls, [112, 0], at(1))).toBeNull();
});

test("the width of a line counts, in its own unit", () => {
  const wide: MapShape = { ...line("a", 0), kind: "line", points: [[0, 0], [100, 0]], stroke: { ...stroke, width: 10, unit: "map" } }; // prettier-ignore
  expect(findShape([wide], [50, 8], at(2))?.distance).toBe(6);
  expect(findShape([line("a", 0)], [50, 8], at(2, 20))?.distance).toBe(15);
});

test("a filled shape is hit inside, an outlined one only on its border", () => {
  const rect = { x: 0, y: 0, width: 100, height: 100 };
  const outlined: MapShape = { id: "r", kind: "rect", rect, stroke };
  expect(findShape([outlined], [50, 50], at(1))).toBeNull();
  // The last side closes it.
  expect(findShape([outlined], [3, 50], at(1))?.position).toEqual([0, 50]);
  const filled: MapShape = { ...outlined, fill: { color: "red" } };
  expect(findShape([filled], [50, 50], at(1))?.distance).toBe(0);
  const notch: MapShape = { id: "p", kind: "polygon", points: [[0, 0], [100, 0], [100, 100], [50, 20], [0, 100]], fill: { color: "red" } }; // prettier-ignore
  expect(findShape([notch], [50, 90], at(1))).toBeNull();
  expect(findShape([notch], [10, 50], at(1))?.distance).toBe(0);
});

test("a point has its radius on the screen, a circle on the map", () => {
  const point: MapShape = { id: "p", kind: "point", position: [0, 0], radius: 8, fill: { color: "red" } }; // prettier-ignore
  expect(findShape([point], [1, 0], at(4))?.distance).toBe(0);
  expect(findShape([point], [4, 0], at(4))?.distance).toBe(8);
  const circle: MapShape = { id: "c", kind: "circle", center: [0, 0], radius: 50, stroke };
  expect(findShape([circle], [0, 0], at(1))).toBeNull();
  expect(findShape([circle], [0, 45], at(1))).toMatchObject({ distance: 4, position: [0, 50] });
});

test("at the same distance the last one wins, and labels do not count", () => {
  const label: MapShape = { id: "l", kind: "label", position: [50, 0], text: "5 m", color: "red" };
  expect(findShape([line("a", 0), line("b", 0), label], [50, 0], at(1))?.shape.id).toBe("b");
  expect(findShape([], [0, 0], at(1))).toBeNull();
});

const tools: ShapeTools = {
  readColor: () => [1, 0.5, 0, 0.5],
  triangulate: () => [0, 1, 2],
};
const split = (shape: MapShape) => {
  const numbers = toInstances(shape, tools);
  expect(numbers.length % INSTANCE_LENGTH).toBe(0);
  return Array.from({ length: numbers.length / INSTANCE_LENGTH }, (_, i) =>
    numbers.slice(i * INSTANCE_LENGTH, (i + 1) * INSTANCE_LENGTH),
  );
};

test("a line is one instance for each segment, and its dashes go on past the corners", () => {
  const instances = split({ id: "l", kind: "line", points: [[0, 0], [3, 4], [3, 10]], stroke: { ...stroke, dash: [4, 2], alpha: 0.5 } }); // prettier-ignore
  expect(instances).toEqual([
    [0, 0, 3, 4, 1, 4, 2, 0, 1, 1, 0, 0.25, 0.125, 0, 0.25],
    [3, 4, 3, 10, 1, 4, 2, 5, 1, 1, 0, 0.25, 0.125, 0, 0.25],
  ]);
});

test("closed shapes are filled first, then closed by a last segment", () => {
  const triangle = split({ id: "t", kind: "polygon", points: [[0, 0], [4, 0], [0, 4]], stroke, fill: { color: "red" } }); // prettier-ignore
  expect(triangle.map((numbers) => numbers[8])).toEqual([0, 1, 1, 1]);
  expect(triangle[0]?.slice(0, 6)).toEqual([0, 0, 4, 0, 0, 4]);
  expect(triangle[3]?.slice(0, 4)).toEqual([0, 4, 0, 0]);
  const point = split({ id: "p", kind: "point", position: [1, 2], radius: 5, stroke, fill: { color: "red" } }); // prettier-ignore
  expect(point.map((numbers) => numbers.slice(8, 11))).toEqual([[2, 0, 1], [3, 1, 1]]); // prettier-ignore
  expect(split({ id: "e", kind: "polygon", points: [], stroke })).toEqual([]);
});
