import type { Backend } from "./backend.ts";
import { createHttpRequests } from "./http-requests.ts";
import { createServerTables } from "./server-tables.ts";

/** The server that this page comes from. */
export function createServerBackend(): Backend {
  const tables = createServerTables();
  const listeners = new Set<() => void>();
  const requests = createHttpRequests({
    onSessionEnd: () => {
      for (const listener of [...listeners]) listener();
    },
  });
  return {
    requests,
    openGmTable: tables.openGmTable,
    // Until the link of the players' screen opens the files too, its map has no image.
    openPlayersTable: (key) => ({ imageSource: () => undefined, ...tables.openPlayersTable(key) }),
    onSessionEnd(listener) {
      const entry = () => listener();
      const forgetTables = tables.onSessionEnd(entry);
      listeners.add(entry);
      return () => {
        forgetTables();
        listeners.delete(entry);
      };
    },
  };
}
