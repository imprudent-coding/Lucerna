import type { Point } from "@lucerna/schema";
import type { Random } from "./random.ts";

/** A rectangle in squares. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export type OpeningKind = "open_door" | "closed_door" | "secret_door" | "window";

export interface Building {
  /** In squares. */
  walls: Point[][];
  /** In squares. */
  openings: { kind: OpeningKind; from: Point; to: Point }[];
  rooms: Area[];
  corridors: Area[];
}

const ROOM = { min: 4, max: 7 };
const CORRIDOR_HEIGHT = 2;
/** Two rows of rooms with a corridor between them. */
export const WING_HEIGHT = 2 * ROOM.min + CORRIDOR_HEIGHT;

/**
 * One or more wings, one above the other. Every room has a door to the corridor of its wing, and
 * every corridor has a door to the outside at both ends. Walls have a vertex where others join.
 */
export function createBuilding(area: Area, random: Random): Building {
  const building: Building = { walls: [], openings: [], rooms: [], corridors: [] };
  const { rooms, corridors, openings } = building;
  const doorKind = () => (random.next() < 0.5 ? "open_door" : "closed_door");

  const wings = Math.floor((area.bottom - area.top) / WING_HEIGHT);
  let top = area.top;
  for (let wing = 0; wing < wings; wing++) {
    const bottom = top + Math.floor((area.bottom - top) / (wings - wing));
    const corridorTop = random.integer(top + ROOM.min, bottom - ROOM.min - CORRIDOR_HEIGHT);
    const corridorBottom = corridorTop + CORRIDOR_HEIGHT;
    corridors.push({ ...area, top: corridorTop, bottom: corridorBottom });
    for (const x of [area.left, area.right]) {
      const y = random.integer(corridorTop, corridorBottom - 1);
      openings.push({ kind: doorKind(), from: [x, y], to: [x, y + 1] });
    }

    const above = createRooms({ ...area, top, bottom: corridorTop }, random);
    const below = createRooms({ ...area, top: corridorBottom, bottom }, random);
    for (const room of above) openings.push(doorOn(room, corridorTop, doorKind(), random));
    for (const room of below) openings.push(doorOn(room, corridorBottom, doorKind(), random));
    if (top === area.top) {
      for (const room of above) openings.push(doorOn(room, top, "window", random));
    }
    if (bottom === area.bottom) {
      for (const room of below) openings.push(doorOn(room, bottom, "window", random));
    }
    rooms.push(...above, ...below);
    top = bottom;
  }

  // The first two rooms share a wall: a wing is always wider than one room.
  const [first] = rooms;
  if (first !== undefined) {
    const y = random.integer(first.top + 1, first.bottom - 2);
    openings.push({ kind: "secret_door", from: [first.right, y], to: [first.right, y + 1] });
  }
  // Every map has both an open and a closed door.
  const doors = openings.filter(({ kind }) => kind === "open_door" || kind === "closed_door");
  const [one, two] = doors;
  if (one !== undefined && two !== undefined) {
    one.kind = "open_door";
    two.kind = "closed_door";
  }

  building.walls = createWalls(area, rooms);
  return building;
}

function createRooms(row: Area, random: Random): Area[] {
  const rooms: Area[] = [];
  let { left } = row;
  while (row.right - left > ROOM.max) {
    const width = random.integer(ROOM.min, Math.min(ROOM.max, row.right - left - ROOM.min));
    rooms.push({ ...row, left, right: left + width });
    left += width;
  }
  rooms.push({ ...row, left });
  return rooms;
}

/** An opening of one square on a horizontal wall of a room, away from its corners. */
function doorOn(
  room: Area,
  y: number,
  kind: OpeningKind,
  random: Random,
): Building["openings"][number] {
  const x = random.integer(room.left + 1, room.right - 2);
  return { kind, from: [x, y], to: [x + 1, y] };
}

function createWalls(area: Area, rooms: readonly Area[]): Point[][] {
  const heights = sortedUnique(rooms.flatMap(({ top, bottom }) => [top, bottom]));
  const horizontal = heights.map((y) => {
    const touching = rooms.filter(({ top, bottom }) => top === y || bottom === y);
    return sortedUnique(touching.flatMap(({ left, right }) => [left, right])).map((x): Point => [
      x,
      y,
    ]);
  });
  const sides = [area.left, area.right].map((x) => heights.map((y): Point => [x, y]));
  const dividers = rooms
    .filter(({ right }) => right < area.right)
    .map(({ right, top, bottom }): Point[] => [
      [right, top],
      [right, bottom],
    ]);
  return [...horizontal, ...sides, ...dividers];
}

function sortedUnique(values: readonly number[]): number[] {
  return [...new Set(values)].sort((a, b) => a - b);
}
