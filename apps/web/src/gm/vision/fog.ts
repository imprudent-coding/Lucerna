import { decodeMask, type Exploration, type Point, type Scene, type TableState } from "@lucerna/schema"; // prettier-ignore
import { applyCommand } from "@lucerna/table";
import type { CommandInput } from "../../backend/backend.ts";
import type { FogMarks } from "../../rendering/map-view.ts";

export type PaintFog = Extract<CommandInput, { type: "paint_fog" }>;
export type FogAction = PaintFog["action"];

const HISTORY = { revision: 0, readLast: () => [] };

/**
 * The fog after a command, before its answer: the same code as on the server. There it also looks for what the
 * characters see, which is slow and does not change the fog, so here the scene has no tokens and nobody sees it.
 */
export function paint(
  state: TableState,
  scene: Scene,
  exploration: Exploration | undefined,
  command: PaintFog,
): Exploration | undefined {
  const session = { ...state.session, initiative: [], knownCreatureIds: [] };
  delete session.sceneId;
  delete session.turn;
  const alone: TableState = {
    ...{ ...state, session, scenes: [scene], tokens: [], creatures: [] },
    explorations: exploration ? [exploration] : [],
  };
  delete alone.scene;
  delete alone.exploration;
  const result = applyCommand(
    alone,
    { ...command, requestId: "preview" },
    { newId: () => "preview", findImage: () => undefined, history: HISTORY },
  );
  return result.ok ? result.state.explorations[0] : exploration;
}

/** A command that grows while the pointer moves. */
export interface Draft {
  /** The same for the whole stroke. */
  readonly stroke: object;
  readonly command: PaintFog;
}

/** What a stroke does to the fog. Of a brush that goes on, it adds only the new part. */
export class DraftPreview {
  #last: {
    readonly base: Exploration | undefined;
    readonly stroke: object;
    readonly count: number;
    readonly result: Exploration | undefined;
  } | null = null;

  update(
    state: TableState,
    scene: Scene,
    base: Exploration | undefined,
    { stroke, command }: Draft,
  ): Exploration | undefined {
    const { shape } = command;
    if (shape.type !== "brush") return paint(state, scene, base, command);
    const { points } = shape;
    const last = this.#last;
    const isSame = last?.stroke === stroke && last.base === base && last.count <= points.length;
    if (isSame && last.count === points.length) return last.result;
    const added = isSame ? points.slice(last.count - 1) : points;
    const part = { ...command, shape: { ...shape, points: added } };
    const result = paint(state, scene, isSame ? last.result : base, part);
    this.#last = { base, stroke, count: points.length, result };
    return result;
  }
}

type Painted = Pick<Exploration, "cellSize" | "columns" | "rows" | "covered" | "revealed">;

/** Null if the GM painted nothing. */
export function toFogMarks(
  { cellSize, columns, rows, covered, revealed }: Painted,
  isStrong: boolean,
): FogMarks | null {
  if (covered === undefined && revealed === undefined) return null;
  return {
    cells: {
      ...{ cellSize, columns, rows },
      explored: revealed === undefined ? new Uint8Array(0) : decodeMask(revealed),
      covered: covered === undefined ? undefined : decodeMask(covered),
    },
    isStrong,
  };
}

/** A tenth of a pixel is enough, and makes a shorter message. */
export const roundPoint = ([x, y]: readonly [number, number]): Point => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]; // prettier-ignore
