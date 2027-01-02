import type { TableState } from "@lucerna/schema";
import type { GmTable } from "../../backend/backend.ts";

/** As on the server: a lowered curtain is what the players see, whatever the mode. */
export const isFrozen = ({ session }: TableState): boolean =>
  session.visionMode === "frozen" && !session.curtain.lowered;

/**
 * Follows a table to know what its players' screen shows. While the screen is frozen that is the state before, which
 * only a window that was there has: the server does not send it to the GM.
 */
export class PlayersState {
  readonly #table: GmTable;
  #read: TableState | null = null;
  #shown: TableState | null = null;
  #wasLost = false;

  constructor(table: GmTable) {
    this.#table = table;
  }

  /** Call it at each change of the table. Null if it cannot be known. */
  readonly read = (): TableState | null => {
    const { content, connection } = this.#table.getSnapshot();
    if (connection !== "connected") this.#wasLost = true;
    else if (content && content !== this.#read) {
      if (!isFrozen(content)) this.#shown = content;
      // The screen can have been used and frozen again in the meantime.
      else if (this.#wasLost) this.#shown = null;
      this.#read = content;
      this.#wasLost = false;
    }
    return this.#shown;
  };
}
