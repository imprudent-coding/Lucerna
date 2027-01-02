import type { TableState, VisionMode } from "@lucerna/schema";
import type { GmTable } from "../../backend/backend.ts";

/** As on the server: a lowered curtain is what the players see, whatever the mode. */
export const isFrozen = ({ session }: TableState): boolean =>
  session.visionMode === "frozen" && !session.curtain.lowered;

/** What is known of the players' screen. */
export interface Shown {
  /** The state that it shows. Null if it cannot be known. */
  readonly state: TableState | null;
  /** The last mode that was not `frozen`. Under the curtain the screen shows the state, and not this. */
  readonly mode: VisionMode | null;
}

/**
 * Follows a table to know what its players' screen shows. While the screen is frozen that is the state before, which
 * only a window that was there has: the server does not send it to the GM.
 */
export class PlayersState {
  readonly #table: GmTable;
  #read: TableState | null = null;
  #shown: Shown = { state: null, mode: null };
  #wasLost = false;

  constructor(table: GmTable) {
    this.#table = table;
  }

  /** Call it at each change of the table. */
  readonly read = (): Shown => {
    const { content, connection } = this.#table.getSnapshot();
    if (connection !== "connected") this.#wasLost = true;
    else if (content && content !== this.#read) {
      const { visionMode } = content.session;
      const mode = visionMode === "frozen" ? this.#shown.mode : visionMode;
      if (!isFrozen(content)) this.#shown = { state: content, mode };
      // The screen can have been used and frozen again in the meantime.
      else if (this.#wasLost) this.#shown = { state: null, mode };
      this.#read = content;
      this.#wasLost = false;
    }
    return this.#shown;
  };
}
