import type { Backend, GmTable, PlayersTable } from "./backend.ts";
import { GmConnection, PlayersConnection, type ConnectionOptions } from "./table-connection.ts";

const CHECK_TIMEOUT_MS = 10_000;

/** The tables of a `Backend` that are on the server this page comes from. */
export interface ServerTables extends Pick<Backend, "openGmTable" | "onSessionEnd"> {
  /** The caller adds `imageSource`, which depends on how the link opens the files. */
  openPlayersTable(key: string): Omit<PlayersTable, "imageSource">;
}

export function createServerTables(
  { createSocket, isSignedIn }: Pick<ConnectionOptions, "createSocket" | "isSignedIn"> = {
    createSocket: () => new WebSocket(new URL("/ws", location.href.replace(/^http/, "ws"))),
    isSignedIn: askServer,
  },
): ServerTables {
  const sessionListeners = new Set<() => void>();
  const onSessionEnd = () => {
    for (const listener of [...sessionListeners]) listener();
  };
  return {
    openGmTable(campaignId): GmTable {
      const connection = new GmConnection(campaignId, {
        createSocket,
        onSessionEnd,
        ...(isSignedIn && { isSignedIn }),
      });
      const { getSnapshot, subscribe, run } = connection;
      const folder = `/api/campaigns/${encodeURIComponent(campaignId)}/images/`;
      return {
        getSnapshot,
        subscribe,
        send: run,
        imageSource: (id) => (getSnapshot().content ? folder + encodeURIComponent(id) : undefined),
      };
    },
    openPlayersTable(key) {
      const { getSnapshot, subscribe } = new PlayersConnection(key, { createSocket });
      return { getSnapshot, subscribe };
    },
    onSessionEnd(listener) {
      const entry = () => listener();
      sessionListeners.add(entry);
      return () => sessionListeners.delete(entry);
    },
  };
}

async function askServer(): Promise<boolean | undefined> {
  try {
    const signal = AbortSignal.timeout(CHECK_TIMEOUT_MS);
    const { status, ok } = await fetch("/api/me", { signal });
    if (status === 401) return false;
    return ok ? true : undefined;
  } catch {
    return undefined;
  }
}
