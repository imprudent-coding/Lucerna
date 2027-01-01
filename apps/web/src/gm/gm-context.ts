import type { Point } from "@lucerna/engine";
import type { Scene, TableState } from "@lucerna/schema";
import { createContext, use } from "react";
import type { CommandInput, GmTable } from "../backend/backend.ts";
import type { SceneToken } from "../map/map-model.ts";
import type { MapView, TokenMove } from "../rendering/map-view.ts";

/** What the tools and the panels can use. */
export interface Gm {
  readonly state: TableState;
  /** The one on the map. */
  readonly scene: Scene | undefined;
  /** Those of the scene, where the GM last put them. */
  readonly tokens: readonly SceneToken[];
  readonly selectedId: string | null;
  readonly select: (tokenId: string | null) => void;
  /** Null while it is not ready. */
  readonly view: MapView | null;
  readonly imageSource: GmTable["imageSource"];
  /** Sends a command. An error is shown to the user, and is in the result too. */
  readonly send: (command: CommandInput) => ReturnType<GmTable["send"]>;
  /** Shows the tokens there at once. The promise is rejected if the move is refused. */
  readonly moveTokens: (moves: readonly TokenMove[]) => Promise<void>;
  /** The selected token, by whole squares. */
  readonly moveSelected: (squares: Point) => void;
}

export const GmContext = createContext<Gm | null>(null);

export function useGm(): Gm {
  const gm = use(GmContext);
  if (!gm) throw new Error("This is not in the GM screen");
  return gm;
}
