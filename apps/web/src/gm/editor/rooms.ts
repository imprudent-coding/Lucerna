import { distance, pointInPolygon, pointSegmentDistance, segment, segmentIntersection } from "@lucerna/engine"; // prettier-ignore
import type { Point, Wall } from "@lucerna/schema";

/** Walls nearer than this, in pixels of the image, are joined. */
const JOINED = 0.01;

/** The closed walls around a point, or null if a gap leads out. */
export type FindRoom = (point: Point) => Point[] | null;

/** Doors and windows do not matter: under them the wall goes on. Reads the walls once, for many points. */
export function roomsOf(walls: readonly Wall[]): FindRoom {
  const { nodes, next, edges } = graphOf(walls);
  return (point) => {
    const [x, y] = point;
    // From the point to the right. The first walls can be those of something inside the room.
    const met = edges.flatMap(([from, to]) => {
      const [a, b] = [nodes[from], nodes[to]];
      if (!a || !b || a[1] > y === b[1] > y) return [];
      const at = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
      // With the point on the same side as the inside of the room.
      return at > x ? [{ at, side: b[1] > a[1] ? [from, to] : [to, from] }] : [];
    });
    const seen = new Set<string>();
    for (const { side } of met.sort((a, b) => a.at - b.at)) {
      const walk: number[] = [];
      let [from = 0, to = 0] = side;
      while (!seen.has(`${from} ${to}`)) {
        seen.add(`${from} ${to}`);
        walk.push(from);
        [from, to] = [to, next(from, to)];
      }
      for (const ring of ringsOf(walk)) {
        const room = ring.map((node): Point => [...(nodes[node] ?? point)]);
        if (areaOf(room) > 0 && pointInPolygon(point, room)) return withoutUseless(room);
      }
    }
    return null;
  };
}

/** Where the walls meet, and the pieces between, without those that lead nowhere. */
function graphOf(walls: readonly Wall[]) {
  const nodes: Point[] = [];
  const cells = new Map<string, number>();
  const nodeAt = (point: Point): number => {
    const [column, row] = [Math.round(point[0] / JOINED), Math.round(point[1] / JOINED)];
    for (const dx of [0, -1, 1]) {
      for (const dy of [0, -1, 1]) {
        const node = cells.get(`${column + dx} ${row + dy}`);
        if (node !== undefined) return node;
      }
    }
    cells.set(`${column} ${row}`, nodes.length);
    return nodes.push(point) - 1;
  };

  const pieces = walls.flatMap(({ points }) =>
    points.slice(1).map((b, index) => {
      const a = points[index] ?? b;
      return { a, b, line: segment(a, b), on: [a, b] };
    }),
  );
  for (const [index, one] of pieces.entries()) {
    const [left, right] = [Math.min(one.a[0], one.b[0]) - JOINED, Math.max(one.a[0], one.b[0]) + JOINED]; // prettier-ignore
    const [top, bottom] = [Math.min(one.a[1], one.b[1]) - JOINED, Math.max(one.a[1], one.b[1]) + JOINED]; // prettier-ignore
    for (let other = index + 1; other < pieces.length; other++) {
      const two = pieces[other];
      if (!two) break;
      if (Math.max(two.a[0], two.b[0]) < left || Math.min(two.a[0], two.b[0]) > right) continue;
      if (Math.max(two.a[1], two.b[1]) < top || Math.min(two.a[1], two.b[1]) > bottom) continue;
      const shared = segmentIntersection(one.line, two.line);
      if (shared?.kind === "point") {
        one.on.push([...shared.point]);
        two.on.push([...shared.point]);
      }
      for (const end of [two.a, two.b]) if (isNear(end, one.line)) one.on.push(end);
      for (const end of [one.a, one.b]) if (isNear(end, two.line)) two.on.push(end);
    }
  }

  const neighbors: Set<number>[] = [];
  const of = (node: number) => (neighbors[node] ??= new Set());
  for (const { a, on } of pieces) {
    const along = on.sort((p, q) => distance(a, p) - distance(a, q)).map(nodeAt);
    for (const [index, node] of along.slice(1).entries()) {
      const last = along[index];
      if (last === undefined || last === node) continue;
      of(last).add(node);
      of(node).add(last);
    }
  }
  const ends = nodes.flatMap((_, node) => (neighbors[node]?.size === 1 ? [node] : []));
  for (let node = ends.pop(); node !== undefined; node = ends.pop()) {
    for (const other of neighbors[node] ?? []) {
      of(other).delete(node);
      if (of(other).size === 1) ends.push(other);
    }
    neighbors[node]?.clear();
  }

  const turning = nodes.map((point, node) => {
    const angle = (other: number) => {
      const [x, y] = nodes[other] ?? point;
      return Math.atan2(y - point[1], x - point[0]);
    };
    return [...(neighbors[node] ?? [])].sort((a, b) => angle(a) - angle(b));
  });
  /** The next side of the room that has the side between two points. */
  const next = (from: number, to: number): number => {
    const around = turning[to] ?? [];
    return around.at(around.indexOf(from) - 1) ?? from;
  };
  const edges = turning.flatMap((others, node) =>
    others.filter((other) => other > node).map((other): [number, number] => [node, other]),
  );
  return { nodes, next, edges };
}

const isNear = ([x, y]: Point, line: ReturnType<typeof segment>) =>
  pointSegmentDistance(x, y, line) <= JOINED;

/** A walk that passes more than once at a point, as around a pillar joined to a wall, in simple rings. */
function ringsOf(walk: readonly number[]): number[][] {
  const rings: number[][] = [];
  const open: number[] = [];
  for (const node of walk) {
    const start = open.indexOf(node);
    if (start >= 0) rings.push(open.splice(start));
    open.push(node);
  }
  return [...rings, open];
}

/** Positive for the walk around the inside of a room, negative for the one around the outside. */
const areaOf = (ring: readonly Point[]): number =>
  ring.reduce((sum, [bx, by], index) => {
    const [ax, ay] = ring.at(index - 1) ?? [bx, by];
    return sum + ax * by - bx * ay;
  }, 0);

/** Without the points in the middle of a straight side, where only another wall ends. */
function withoutUseless(ring: readonly Point[]): Point[] {
  const kept: Point[] = [];
  for (const [index, point] of ring.entries()) {
    const [before, after] = [kept.at(-1) ?? ring.at(-1), ring[(index + 1) % ring.length]];
    if (!before || !after || !isNear(point, segment(before, after))) kept.push(point);
  }
  return kept;
}
