import {
  encodeMask,
  type Changes,
  type Exploration,
  type ImageSize,
  type TableState,
} from "@lucerna/schema";
import {
  addMask,
  cellsOf,
  convertMask,
  emptyMask,
  fillRectangle,
  fillStroke,
  newExploration,
  readMask,
  removeMask,
  writeMask,
} from "./cells.ts";
import type { CommandOf } from "./handlers.ts";
import { findScene } from "./scenes.ts";

/** Larger differences are not due to rounding: the same that `rescaleScene` accepts. */
const ASPECT_RATIO_TOLERANCE = 0.01;

const findExploration = (state: TableState, id: string) =>
  state.explorations.find(({ sceneId }) => sceneId === id);

type Fog = Pick<Exploration, "covered" | "revealed">;

/** An empty mask is as if it were not there. */
export function withFog(exploration: Exploration, { covered, revealed }: Fog): Exploration {
  const { sceneId, cellSize, columns, rows, seen } = exploration;
  return {
    ...{ sceneId, cellSize, columns, rows, seen },
    ...(covered !== undefined && { covered }),
    ...(revealed !== undefined && { revealed }),
  };
}

/** The last stroke wins: what it covers is no longer revealed, and the opposite. */
export function paintFog(
  state: TableState,
  { sceneId, action, shape }: CommandOf<"paint_fog">,
): Changes {
  const scene = findScene(state, sceneId);
  const before = findExploration(state, sceneId) ?? newExploration(sceneId, scene.image);
  const painted = emptyMask(before);
  if (shape.type === "brush") fillStroke(painted, before, shape.points, shape.radius);
  else fillRectangle(painted, before, shape.area);
  const change = (kind: "covered" | "revealed", isAdded: boolean) => {
    const mask = readMask(before[kind]) ?? emptyMask(before);
    if (isAdded) addMask(mask, painted);
    else removeMask(mask, painted);
    return writeMask(mask);
  };
  const covered = change("covered", action === "cover");
  const revealed = change("revealed", action === "reveal");
  if (covered === before.covered && revealed === before.revealed) return {};
  return { explorations: [withFog(before, { covered, revealed })] };
}

export function clearFog(state: TableState, { sceneId }: CommandOf<"clear_fog">): Changes {
  findScene(state, sceneId);
  const exploration = findExploration(state, sceneId);
  return exploration ? { explorations: [withFog(exploration, {})] } : {};
}

/** What the characters see now is explored again at once. */
export function clearExploration(
  state: TableState,
  { sceneId }: CommandOf<"clear_exploration">,
): Changes {
  findScene(state, sceneId);
  const exploration = findExploration(state, sceneId);
  if (!exploration) return {};
  return { explorations: [{ ...exploration, seen: encodeMask(emptyMask(exploration)) }] };
}

/**
 * For an image of another size. One with other proportions is another drawing: nothing of it was explored or
 * revealed, but what was covered stays covered, as it can hide the tokens that stay there.
 */
export function rescaleExploration(
  exploration: Exploration,
  from: ImageSize,
  to: ImageSize,
): Exploration {
  const cells = cellsOf(to);
  const ratio = (to.width * from.height) / (to.height * from.width);
  const isSameDrawing = Math.max(ratio, 1 / ratio) <= 1 + ASPECT_RATIO_TOLERANCE;
  const convert = (mask: Uint8Array | undefined, any: boolean) =>
    mask && convertMask(mask, { cells: exploration, image: from }, { cells, image: to }, any);
  const seen = isSameDrawing ? convert(readMask(exploration.seen), false) : undefined;
  const revealed = isSameDrawing ? convert(readMask(exploration.revealed), false) : undefined;
  const covered = convert(readMask(exploration.covered), true);
  const converted = { sceneId: exploration.sceneId, ...cells, seen: encodeMask(seen ?? emptyMask(cells)) }; // prettier-ignore
  return withFog(converted, {
    covered: covered && writeMask(covered),
    revealed: revealed && writeMask(revealed),
  });
}
