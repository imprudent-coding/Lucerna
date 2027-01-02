import { cutOpenings, distance, type Point } from "@lucerna/engine";
import type { Opening, Scene, Wall } from "@lucerna/schema";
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

/** On the map and in the legend. Each also has a shape of its own, as colors alone are not enough. */
export const COLORS = {
  wall: WALL.editor.line.color,
  door: "#c6f06a",
  secret_door: "#d9b0ff",
  window: "#ffffff",
  edge: EDGE,
} as const;
/** In both languages: "secret" and "segreta". */
export const SECRET_MARK = "S";

interface CutWall {
  readonly doors: readonly Opening[];
  readonly lines: readonly (readonly Point[])[];
}
const cutWalls = new WeakMap<Wall, CutWall>();
const NO_DOORS: readonly Opening[] = [];

/** The lines of a wall without the stretches under these doors, and the same objects if nothing changed. */
function linesOf(wall: Wall, doors: readonly Opening[]): CutWall {
  const last = cutWalls.get(wall);
  const isSame = last?.doors.length === doors.length && doors.every((door, i) => door === last.doors[i]); // prettier-ignore
  if (last && isSame) return last;
  const lines =
    doors.length === 0
      ? [wall.points]
      : cutOpenings([wall], doors).walls.map(({ ax, ay, bx, by }): Point[] => [[ax, ay], [bx, by]]); // prettier-ignore
  const made = { doors, lines };
  cutWalls.set(wall, made);
  return made;
}

/** Their walls stop there, as the light and the tokens go through. */
const openDoorsOf = (openings: readonly Opening[]) =>
  openings.filter((opening) => opening.type === "door" && opening.state === "open");

function cutWallsOf({ walls, openings }: Elements): CutWall[] {
  const doors = openDoorsOf(openings);
  return walls.map((wall) => linesOf(wall, doors.length > 0 ? near(wall, doors) : NO_DOORS));
}

/** A quick choice, as it is made for every wall. */
function near({ points }: Wall, doors: readonly Opening[]): readonly Opening[] {
  const reach = 4;
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; // prettier-ignore
  return doors.filter(
    ({ from: [ax, ay], to: [bx, by] }) =>
      Math.max(ax, bx) >= left - reach &&
      Math.min(ax, bx) <= right + reach &&
      Math.max(ay, by) >= top - reach &&
      Math.min(ay, by) <= bottom + reach,
  );
}

const wallPart = (part: string, stroke: LineShape["stroke"]) =>
  remember(({ lines }: CutWall) =>
    lines.map((points): MapShape => ({ id: part, kind: "line", points, stroke })),
  );
const wallEdge = {
  editor: wallPart("edge", WALL.editor.edge),
  play: wallPart("edge", WALL.play.edge),
};
const wallLine = {
  editor: wallPart("line", WALL.editor.line),
  play: wallPart("line", WALL.play.line),
};
const selectedWallEdge = wallPart("selected-edge", { color: EDGE, width: 10 });
const selectedWallLine = wallPart("selected", SELECTED);

type LineShape = Extract<MapShape, { kind: "line" }>;

/** The free end of the leaf of an open door. It turns on `from`, and is as long as the door is wide. */
export const leafEndOf = ({ from, to }: Opening): Point => [
  from[0] + to[1] - from[1],
  from[1] - to[0] + from[0],
];

/** How much thinner than in the editor. */
const SIZES = { editor: 1, play: 0.7 } as const;

/**
 * A closed door is a thick bar, an open one a gap with its leaf turned into the room, a window a bar
 * with a line inside, and a secret door a dashed bar with a letter.
 */
function openingShapes(opening: Opening, look: Look): MapShape[] {
  const { id, from, to, type } = opening;
  const k = SIZES[look];
  const color = COLORS[type];
  const line = (part: string, points: readonly Point[], width: number, rest: Partial<LineShape["stroke"]> = {}): MapShape => // prettier-ignore
    ({ id: `${id} ${part}`, kind: "line", points, stroke: { color: EDGE, width: width * k, ...rest } }); // prettier-ignore
  const bar = [from, to];
  if (type === "window") {
    return [line("edge", bar, 13), line("glass", bar, 9, { color }), line("middle", bar, 3)];
  }
  if (type === "secret_door") {
    const position: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    return [
      line("edge", bar, 11),
      line("dashes", bar, 6, { color, dash: [5 * k, 4 * k] }),
      { id: `${id} mark`, kind: "point", position, radius: 10 * k, fill: { color: EDGE }, stroke: { color, width: 2 * k } }, // prettier-ignore
      { id: `${id} letter`, kind: "label", position, text: SECRET_MARK, color, size: 14 * k },
    ];
  }
  if (opening.state === "closed") {
    return [line("edge", bar, 14), line("leaf", bar, 9, { color })];
  }
  const end = leafEndOf(opening);
  const leaf = [from, end];
  const [radius, start] = [distance(from, to), Math.atan2(end[1] - from[1], end[0] - from[0])];
  const arc = Array.from({ length: 9 }, (_, index): Point => {
    const angle = start + (index / 8) * (Math.PI / 2);
    return [from[0] + radius * Math.cos(angle), from[1] + radius * Math.sin(angle)];
  });
  const post = (part: string, position: Point): MapShape =>
    ({ id: `${id} ${part}`, kind: "point", position, radius: 4 * k, fill: { color }, stroke: { color: EDGE, width: 2 * k } }); // prettier-ignore
  return [
    line("swing-edge", arc, 4, { alpha: 0.6 }),
    line("swing", arc, 1.5, { color }),
    line("edge", leaf, 11),
    line("leaf", leaf, 6, { color }),
    post("hinge", from),
    post("post", to),
  ];
}

const shapesOfOpening = {
  editor: remember((opening: Opening) => openingShapes(opening, "editor")),
  play: remember((opening: Opening) => openingShapes(opening, "play")),
};

type Elements = Pick<Scene, "walls" | "openings">;

/** The one place that says how the elements of a scene look. */
export function shapesOf(scene: Elements, look: Look): MapShape[] {
  const walls = cutWallsOf(scene);
  return [
    // All the edges first, or the one of a wall would cut those joined to it.
    ...walls.flatMap(wallEdge[look]),
    ...walls.flatMap(wallLine[look]),
    ...scene.openings.flatMap(shapesOfOpening[look]),
  ];
}

const halo = (width: number) =>
  remember(({ id, from, to }: Opening) => [
    { id: `${id} halo-edge`, kind: "line", points: [from, to], stroke: { color: EDGE, width: width + 4 } }, // prettier-ignore
    { id: `${id} halo`, kind: "line", points: [from, to], stroke: { color: SELECTED.color, width } }, // prettier-ignore
  ]);
const haloOf = { editor: halo(20), play: halo(15) };

/** An opening with a border that says that it is the one meant. */
export const highlightOf = (opening: Opening, look: Look): MapShape[] => [
  ...haloOf[look](opening),
  ...shapesOfOpening[look](opening),
];

/** Over the elements, those that are selected. */
export function selectedShapesOf(scene: Elements, ids: ReadonlySet<string>): MapShape[] {
  const walls = cutWallsOf(scene).filter((_, index) => ids.has(scene.walls[index]?.id ?? ""));
  const openings = scene.openings.filter(({ id }) => ids.has(id));
  return [
    ...walls.flatMap(selectedWallEdge),
    ...walls.flatMap(selectedWallLine),
    ...openings.flatMap(haloOf.editor),
    // Those on a selected wall too, or it would cover them.
    ...(walls.length > 0 ? scene.openings : openings).flatMap(shapesOfOpening.editor),
  ];
}

const HANDLE = { fill: { color: "#ffffff" }, stroke: { color: EDGE, width: 2 } } as const;

const handlesOfWall = remember(({ id, points }: Wall) =>
  points.map((position, index): MapShape => {
    return { id: `${id} ${index}`, kind: "point", position, radius: 4.5, ...HANDLE };
  }),
);

/** The corners of the walls, to grab. */
export const handlesOf = ({ walls }: Pick<Scene, "walls">): MapShape[] =>
  walls.flatMap(handlesOfWall);

/** The two ends of an opening, to make it wider or narrower. */
export const endHandlesOf = ({ id, from, to }: Opening): MapShape[] =>
  [from, to].map((position, index) => {
    const stroke = { color: EDGE, width: 2.5 };
    return { id: `${id} end ${index}`, kind: "point", position, radius: 6, fill: { color: "#ffffff" }, stroke }; // prettier-ignore
  });

const WARNING = "#ff6b5e";

/** What is asked cannot be done there, and why. */
export function refusalSign([x, y]: Point, text: string, scale: number): MapShape[] {
  const r = 9 / scale;
  const cross = (part: string, color: string, width: number): MapShape[] => [
    { id: `${part} 1`, kind: "line", points: [[x - r, y - r], [x + r, y + r]], stroke: { color, width } }, // prettier-ignore
    { id: `${part} 2`, kind: "line", points: [[x - r, y + r], [x + r, y - r]], stroke: { color, width } }, // prettier-ignore
  ];
  return [
    ...cross("edge", EDGE, 9),
    ...cross("cross", WARNING, 4.5),
    { id: "why", kind: "label", position: [x, y], offset: [0, -28], text, color: "#ffffff" },
  ];
}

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
