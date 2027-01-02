import type { Point } from "@lucerna/engine";
import type { Scene, Wall } from "@lucerna/schema";
import type { MapShape } from "../../rendering/map-view.ts";

/** `editor` is clear on every drawing, `play` is only a reminder for the GM. */
export type Look = "editor" | "play";
type Shapes = readonly MapShape[];

/** So that the lines are seen on any color. */
const EDGE = "#15120f";
const WALL = {
  editor: {
    edge: { color: EDGE, width: 7, alpha: 0.75 },
    line: { color: "#5fd0f5", width: 3.5 },
  },
  play: {
    edge: { color: EDGE, width: 3.5, alpha: 0.3 },
    line: { color: "#5fd0f5", width: 1.5, alpha: 0.6 },
  },
} as const;
const SELECTED = { color: "#ffb020", width: 6 } as const;

/** What was made for an object is used again as long as the object is the same: see `MapView.draw`. */
function remember<Item extends object>(make: (item: Item) => Shapes) {
  const made = new WeakMap<Item, Shapes>();
  return (item: Item): Shapes => {
    let shapes = made.get(item);
    if (!shapes) made.set(item, (shapes = make(item)));
    return shapes;
  };
}

const wallEdge = {
  editor: remember((wall: Wall) => [lineOf(wall, "edge", WALL.editor.edge)]),
  play: remember((wall: Wall) => [lineOf(wall, "edge", WALL.play.edge)]),
};
const wallLine = {
  editor: remember((wall: Wall) => [lineOf(wall, "line", WALL.editor.line)]),
  play: remember((wall: Wall) => [lineOf(wall, "line", WALL.play.line)]),
};
const selectedWall = remember((wall: Wall) => [
  lineOf(wall, "selected-edge", { color: EDGE, width: 10 }),
  lineOf(wall, "selected", SELECTED),
]);

function lineOf(
  { id, points }: Wall,
  part: string,
  stroke: Extract<MapShape, { kind: "line" }>["stroke"],
): MapShape {
  return { id: `${id} ${part}`, kind: "line", points, stroke };
}

/**
 * The one place that says how the elements of a scene look. Another kind is added after the walls,
 * with a shape of its own and not only another color.
 */
export const shapesOf = ({ walls }: Pick<Scene, "walls">, look: Look): MapShape[] => [
  // All the edges first, or the one of a wall would cut those joined to it.
  ...walls.flatMap(wallEdge[look]),
  ...walls.flatMap(wallLine[look]),
];

/** Over the elements, those that are selected. */
export const selectedShapesOf = (
  { walls }: Pick<Scene, "walls">,
  ids: ReadonlySet<string>,
): MapShape[] => walls.filter(({ id }) => ids.has(id)).flatMap(selectedWall);

const HANDLE = { fill: { color: "#ffffff" }, stroke: { color: EDGE, width: 2 } } as const;

const handlesOfWall = remember(({ id, points }: Wall) =>
  points.map((position, index): MapShape => {
    return { id: `${id} ${index}`, kind: "point", position, radius: 4.5, ...HANDLE };
  }),
);

/** The corners of the walls, to grab. */
export const handlesOf = ({ walls }: Pick<Scene, "walls">): MapShape[] =>
  walls.flatMap(handlesOfWall);

/** What a point is on. Each has its own sign: a ring, a diamond, a cross. */
export function snapSign(
  [x, y]: Point,
  to: "corner" | "wall" | "grid" | "half" | null,
  scale: number,
): MapShape[] {
  const around = (length: number, stroke: { color: string; width: number }): MapShape[] => {
    const r = length / scale;
    if (to === "wall") {
      const points: Point[] = [[x, y - r], [x + r, y], [x, y + r], [x - r, y]]; // prettier-ignore
      return [{ id: `sign${stroke.width}`, kind: "polygon", points, stroke }];
    }
    return [
      { id: `across${stroke.width}`, kind: "line", points: [[x - r, y], [x + r, y]], stroke }, // prettier-ignore
      { id: `down${stroke.width}`, kind: "line", points: [[x, y - r], [x, y + r]], stroke }, // prettier-ignore
    ];
  };
  const color = "#ffb020";
  const dot = { id: "dot", kind: "point", position: [x, y], radius: 3, fill: { color }, stroke: { color: EDGE, width: 1.5 } } as const; // prettier-ignore
  if (to === null) return [dot];
  if (to === "corner") {
    const ring = { kind: "point", position: [x, y], radius: 10 } as const;
    return [
      { ...ring, id: "ring-edge", stroke: { color: EDGE, width: 5 } },
      { ...ring, id: "ring", stroke: { color, width: 2.5 } },
      dot,
    ];
  }
  const length = to === "half" ? 6 : 10;
  return [
    ...around(length, { color: EDGE, width: 5 }),
    ...around(length, { color, width: 2.5 }),
    ...(to === "wall" ? [dot] : []),
  ];
}
