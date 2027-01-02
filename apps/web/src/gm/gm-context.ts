import type { Point } from "@lucerna/engine";
import type { Scene, TableState } from "@lucerna/schema";
import { createContext, use } from "react";
import type { CommandInput, GmTable } from "../backend/backend.ts";
import type { SceneToken } from "../map/map-model.ts";
import type { MapView, TokenMove } from "../rendering/map-view.ts";
import type { Creatures } from "./creatures/use-creatures.ts";
import type { Editing } from "./editor/use-scene-edits.ts";
import type { Vision } from "./vision/use-vision.ts";

/** What the tools and the panels can use. */
export interface Gm {
  readonly state: TableState;
  /** With the changes of the last answer, which `state` has from the next rendering. */
  readonly getState: () => TableState;
  /** The one on the map, with the last edits of this window. */
  readonly scene: Scene | undefined;
  /** Changes what is drawn on it, such as the walls. */
  readonly editing: Editing;
  /** Puts another scene on the map, for this window only. The players go on seeing theirs. */
  readonly openScene: (sceneId: string) => void;
  /** Starts a scene from an image, or gives another image to one, in a dialog. */
  readonly importMap: (file: File | null, sceneId?: string) => void;
  /** How the image of a scene was called, until the grid is confirmed, if it came from this window. */
  readonly fileNameOf: (scene: Scene) => string | undefined;
  /** From now on the grid of the scene is the saved one, whatever the name of the file says. */
  readonly confirmGrid: (sceneId: string) => void;
  /** The active tool draws the grid in its own way. */
  readonly hideGrid: (isHidden: boolean) => void;
  /** Where a `ToolPanel` goes. */
  readonly toolPanel: HTMLElement | null;
  /** Those of the scene, where the GM last put them. */
  readonly tokens: readonly SceneToken[];
  /** One or several of them. */
  readonly selected: readonly SceneToken[];
  /** False while the active tool has the arrow keys: then nothing is selected, whatever asks it. */
  readonly canSelect: boolean;
  /** In place of those selected before. */
  readonly select: (tokenIds: readonly string[]) => void;
  /** Null while it is not ready. */
  readonly view: MapView | null;
  readonly imageSource: GmTable["imageSource"];
  /** The active tool, which a tool that has finished can change. */
  readonly modeId: string;
  readonly setMode: (id: string) => void;
  /** The active tool prepares the scene. See `pausesPlay`. */
  readonly isPlayPaused: boolean;
  /** Chooses the scene of the players. It asks first, if the grid of the scene is not set. */
  readonly showScene: (sceneId: string) => void;
  /** For all those selected, if it is one of them. At a point of the window, or beside the token. */
  readonly openTokenMenu: (tokenId: string, at?: Point) => void;
  /**
   * Sends a command. An error is in the result, and is shown in a notification unless `isSilent`,
   * for a dialog that shows it itself.
   */
  readonly send: (
    command: CommandInput,
    options?: { isSilent?: boolean },
  ) => ReturnType<GmTable["send"]>;
  /** Shows the tokens there at once. The promise is rejected if the move is refused. */
  readonly moveTokens: (moves: readonly TokenMove[]) => Promise<void>;
  /** Their creatures stay. A notification offers to put them back. */
  readonly removeTokens: (tokens: readonly SceneToken[]) => Promise<void>;
  readonly creatures: Creatures;
  /** What the players see now. */
  readonly vision: Vision;
  /** The selected tokens, by one square. */
  readonly moveSelected: (squares: Point) => void;
}

export const GmContext = createContext<Gm | null>(null);

export function useGm(): Gm {
  const gm = use(GmContext);
  if (!gm) throw new Error("This is not in the GM screen");
  return gm;
}
