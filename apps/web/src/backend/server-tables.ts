import type { ErrorResponse, PlayersScreenResponse } from "@lucerna/schema";
import type { Backend, GmTable, PlayersTable } from "./backend.ts";
import { GmConnection, PlayersConnection, type Check } from "./table-connection.ts";

const ANSWER_TIMEOUT_MS = 10_000;

/** The tables of a `Backend` that are on the server this page comes from. */
export type ServerTables = Pick<Backend, "openGmTable" | "openPlayersTable" | "onSessionEnd">;

/** How the tables reach the server. */
interface ServerAccess {
  createSocket: (path: "/ws" | "/ws/players") => WebSocket;
  /** Undefined without an answer. */
  isSignedIn: () => Promise<boolean | undefined>;
  /** Shows the key, and receives the cookie for the images with the `id` of their address. */
  openPlayersScreen: (key: string) => Promise<PlayersScreenResponse | Exclude<Check, "ready">>;
}

export function createServerTables(
  { createSocket, isSignedIn, openPlayersScreen }: ServerAccess = {
    createSocket: (path) => new WebSocket(new URL(path, location.href.replace(/^http/, "ws"))),
    isSignedIn: askServer,
    openPlayersScreen: (key) => sendKey(key),
  },
): ServerTables {
  const sessionListeners = new Set<() => void>();
  const onSessionEnd = () => {
    for (const listener of [...sessionListeners]) listener();
  };
  return {
    openGmTable(campaignId): GmTable {
      const connection = new GmConnection(campaignId, {
        createSocket: () => createSocket("/ws"),
        async check() {
          const answer = await isSignedIn();
          if (answer === undefined) return "no_answer";
          return answer ? "ready" : { code: "not_signed_in", params: {} };
        },
        onSessionEnd,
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
    openPlayersTable(key): PlayersTable {
      let folder = "";
      const { getSnapshot, subscribe } = new PlayersConnection(key, {
        createSocket: () => createSocket("/ws/players"),
        async check() {
          const answer = await openPlayersScreen(key);
          if (answer === "no_answer" || "code" in answer) return answer;
          folder = `/api/players-screens/${encodeURIComponent(answer.id)}/images/`;
          return "ready";
        },
      });
      return {
        getSnapshot,
        subscribe,
        imageSource: (id) => (getSnapshot().content ? folder + encodeURIComponent(id) : undefined),
      };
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
    const signal = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
    const { status, ok } = await fetch("/api/me", { signal });
    if (status === 401) return false;
    return ok ? true : undefined;
  } catch {
    return undefined;
  }
}

/** The key is in the body, as addresses end in the logs of proxies. */
export async function sendKey(
  key: string,
  send: typeof fetch = fetch,
): ReturnType<ServerAccess["openPlayersScreen"]> {
  try {
    const response = await send("/api/players-screens", {
      method: "POST",
      body: JSON.stringify({ key }),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    if (response.ok) return (await response.json()) as PlayersScreenResponse;
    const { error } = (await response.json()) as ErrorResponse;
    // A key that is not even valid is not a key. The other errors can pass.
    const isWrong = error.code === "link_not_valid" || error.code === "invalid_message";
    return isWrong ? { code: "link_not_valid", params: {} } : "no_answer";
  } catch {
    return "no_answer";
  }
}
