import type { Opening, Point, Scene } from "@lucerna/schema";
import { expect, test } from "vitest";
import { findDoor, sortDoors } from "../src/gm/Doors.tsx";
import { leafEndOf, selectedShapesOf, shapesOf } from "../src/gm/editor/elements.ts";
import { findElementAt, idsInside } from "../src/gm/editor/find.ts";
import { changeOpenings, newOpening, putOpening, toggleDoors, withType } from "../src/gm/editor/openings.ts"; // prettier-ignore

const sceneOf = (walls: Point[][], openings: Opening[] = []): Scene => ({
  id: "scene",
  campaignId: "campaign",
  name: "Scene",
  gmNotes: "",
  image: { fileId: "image", width: 1000, height: 1000 },
  grid: { size: 100, offsetX: 0, offsetY: 0 },
  ambientLight: "night",
  walls: walls.map((points, index) => ({ id: `w${index}`, points })),
  openings,
  lights: [],
  zones: [],
  effects: [],
});
const door = (id: string, from: Point, to: Point, state: "open" | "closed" = "closed"): Opening => ({ id, type: "door", state, from, to }); // prettier-ignore
const put = (scene: Scene, point: Point, { width = 100, isSnapping = true } = {}) => {
  const opening = newOpening("new", "door");
  const result = putOpening(scene, point, { opening, width, reach: 24, scale: 1, isSnapping });
  if (!result.ok) return result.reason;
  const added = result.scene.openings.at(-1);
  return added && [added.from, added.to];
};

test("a new door fills a square of the grid, or stays where it is without snapping", () => {
  const scene = sceneOf([[[100, 100], [500, 100]]]); // prettier-ignore
  expect(put(scene, [258, 110])).toEqual([[200, 100], [300, 100]]); // prettier-ignore
  expect(put(scene, [258, 110], { isSnapping: false })).toEqual([[208, 100], [308, 100]]); // prettier-ignore
  expect(put(scene, [105, 100])).toEqual([[100, 100], [200, 100]]); // prettier-ignore
  expect(put(scene, [258, 130])).toBe("no_wall");
});

test("a new door does not fit on a short wall, nor over another one", () => {
  const scene = sceneOf([[[100, 100], [160, 100]], [[300, 300], [500, 300]]], [door("d", [300, 300], [400, 300])]); // prettier-ignore
  expect(put(scene, [130, 100])).toBe("too_narrow");
  expect(put(scene, [130, 100], { width: 50 })).not.toBe("too_narrow");
  expect(put(scene, [350, 300])).toBe("taken");
  expect(put(scene, [405, 300])).toEqual([[400, 300], [500, 300]]); // prettier-ignore
});

test("where two walls cross, a new door stays on the one that was clicked", () => {
  const scene = sceneOf([[[300, 100], [300, 500]], [[100, 300], [500, 300]]]); // prettier-ignore
  expect(put(scene, [303, 300.5], { width: 200 })).toEqual([[200, 300], [400, 300]]); // prettier-ignore
});

test("a change of type keeps the place and the note, and gives a closed door", () => {
  const window: Opening = { id: "o", type: "window", from: [0, 0], to: [9, 0], note: "Broken" };
  const scene = sceneOf([], [window, door("d", [0, 9], [9, 9], "open")]);
  const changed = changeOpenings(scene, new Set(["o"]), withType("door"));
  expect(changed.openings[0]).toEqual({ ...window, type: "door", state: "closed" });
  expect(changed.openings[1]).toBe(scene.openings[1]);
  expect(changeOpenings(scene, new Set(["d"]), withType("door"))).toBe(scene);
  const states = (from: Scene) => toggleDoors(from, new Set(["o", "d"])).openings.map((o) => "state" in o && o.state); // prettier-ignore
  expect(states(changed)).toEqual(["open", "open"]);
  expect(states({ ...changed, openings: [door("d", [0, 0], [9, 0], "open")] })).toEqual(["closed"]);
});

test("the wall stops at an open door and goes on under the others", () => {
  const points: Point[] = [[0, 0], [400, 0]]; // prettier-ignore
  const linesIn = (opening: Opening, isSelected = false) => {
    const scene = sceneOf([points], [opening]);
    const shapes = isSelected ? selectedShapesOf(scene, new Set(["w0"])) : shapesOf(scene, "play");
    return shapes.flatMap((shape) => (shape.kind === "line" && /^(line|selected)$/.test(shape.id) ? [shape.points] : [])); // prettier-ignore
  };
  const open = door("d", [100, 0], [200, 0], "open");
  const cut = [[[0, 0], [100, 0]], [[200, 0], [400, 0]]]; // prettier-ignore
  expect(linesIn(open)).toEqual(cut);
  expect(linesIn(open, true)).toEqual(cut);
  expect(linesIn(door("d", [100, 0], [200, 0]))).toEqual([points]);
  expect(linesIn({ id: "s", type: "secret_door", state: "closed", from: [100, 0], to: [200, 0] })).toEqual([points]); // prettier-ignore
});

test("what does not change keeps its shapes, and each kind has a form of its own", () => {
  const [from, to]: [Point, Point] = [[100, 0], [200, 0]]; // prettier-ignore
  const scene = sceneOf([[[0, 0], [400, 0]]], [door("d", from, to, "open")]); // prettier-ignore
  const again = shapesOf({ ...scene }, "editor");
  for (const [index, shape] of shapesOf(scene, "editor").entries()) expect(again[index]).toBe(shape); // prettier-ignore
  const kinds: Opening[] = [
    door("o", from, to, "open"),
    door("o", from, to),
    { id: "o", type: "secret_door", state: "closed", from, to },
    { id: "o", type: "window", from, to },
  ];
  /** Without the colors. */
  const forms = kinds.map((opening) =>
    JSON.stringify(shapesOf(sceneOf([], [opening]), "play"), (key, value: unknown) =>
      key === "color" || key === "id" ? undefined : value,
    ),
  );
  expect(new Set(forms).size).toBe(4);
});

test("a click finds the nearest door within reach, never a window", () => {
  const open = door("open", [100, 100], [200, 100], "open");
  const scene = sceneOf([], [open, { id: "w", type: "window", from: [300, 100], to: [400, 100] }, door("far", [100, 130], [200, 130])]); // prettier-ignore
  const at = (point: Point, scale = 1, pointerType: "mouse" | "touch" = "mouse") =>
    findDoor(scene, point, { scale, pointerType })?.id;
  expect(at([150, 110])).toBe("open");
  expect(at([150, 118])).toBe("far");
  expect(at(leafEndOf(open) as Point)).toBe("open");
  expect(at([350, 100])).toBe(undefined);
  expect(at([150, 150])).toBe(undefined);
  expect(at([150, 150], 1, "touch")).toBe("far");
  expect(at([150, 150], 0.5)).toBe("far");
  // From near it is as large as on the map.
  expect(at([150, 142], 10)).toBe("far");
});

test("doors are in reading order", () => {
  const scene = sceneOf([], [door("c", [0, 300], [100, 300]), door("b", [500, 110], [600, 110]), door("a", [100, 140], [200, 140])]); // prettier-ignore
  expect(sortDoors(scene).map(({ id }) => id)).toEqual(["a", "b", "c"]);
});

test("the pointer takes a door, its end if it is selected, or the corner beside it", () => {
  const scene = sceneOf([[[100, 100], [400, 100]]], [door("d", [100, 100], [200, 100])]); // prettier-ignore
  const at = (point: Point, ids: string[] = []) => findElementAt(scene, point, 11, new Set(ids));
  expect(at([150, 105])?.kind).toBe("opening");
  expect(at([102, 103])?.kind).toBe("corner");
  expect(at([102, 103], ["d"])).toMatchObject({ kind: "end", end: "from" });
  expect(at([197, 103])?.kind).toBe("opening");
  expect(at([205, 103], ["d"])).toMatchObject({ kind: "end", end: "to" });
  expect(at([300, 103])?.kind).toBe("wall");
  expect(idsInside(scene, { x: 90, y: 90, width: 150, height: 20 })).toEqual(["d"]);
});
