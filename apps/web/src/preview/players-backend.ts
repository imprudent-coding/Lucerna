import type { PlayersView } from "@lucerna/schema";
import type { Backend, PlayersTable, TableSnapshot } from "../backend/backend.ts";
import { createMemoryBackend } from "../backend/memory-backend.ts";
import { PLAYERS_CHANNEL, watchGm, type PlayersMessage } from "./sync.ts";

/** The backend of a players' screen: it has only what the GM screen sends it. */
export function createPlayersBackend(): Backend {
  const empty = { users: [], tables: [], images: new Map(), playersKeys: new Map() };
  return { ...createMemoryBackend(empty), openPlayersTable };
}

function openPlayersTable(key: string): PlayersTable {
  let snapshot: TableSnapshot<PlayersView> = {
    connection: "connecting",
    content: null,
    error: null,
  };
  let images: ReadonlyMap<string, Blob> = new Map();
  const listeners = new Set<() => void>();
  const publish = (next: TableSnapshot<PlayersView>) => {
    snapshot = next;
    for (const listener of listeners) listener();
  };

  const connect = () => {
    const channel = new BroadcastChannel(PLAYERS_CHANNEL);
    const sayHello = () => channel.postMessage({ type: "hello", key } satisfies PlayersMessage);
    const disconnect = () => {
      stopWatching();
      channel.close();
    };
    const stopWatching = watchGm((isOpen) => {
      const isConnected = snapshot.connection === "connected";
      if (isOpen && !isConnected) sayHello();
      if (!isOpen && isConnected) publish({ ...snapshot, connection: "reconnecting" });
    });
    channel.onmessage = ({ data: message }: MessageEvent<PlayersMessage>) => {
      if (message.type === "gm_ready") return sayHello();
      if (message.type === "hello" || message.key !== key) return;
      if (message.type === "link_not_valid") {
        disconnect();
        images = new Map();
        const error = { code: "link_not_valid", params: {} } as const;
        return publish({ connection: "closed", content: null, error });
      }
      const { view } = message;
      // A frozen screen keeps its last image.
      if (view.stage !== "frozen") {
        const known = images;
        // The same file again would be another map for the view.
        images = new Map([...message.images].map(([id, image]) => [id, known.get(id) ?? image]));
      }
      // The GM screen also answers the other players' screens.
      const isSame = JSON.stringify(view) === JSON.stringify(snapshot.content);
      if (isSame && snapshot.connection === "connected") return;
      const content = isSame ? snapshot.content : view;
      publish({ connection: "connected", content, error: null });
    };
    sayHello();
    return disconnect;
  };

  let disconnect = () => {};
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      const entry = () => listener();
      listeners.add(entry);
      if (listeners.size === 1 && snapshot.connection !== "closed") disconnect = connect();
      return () => {
        listeners.delete(entry);
        if (listeners.size > 0) return;
        disconnect();
        if (snapshot.connection !== "closed") snapshot = { ...snapshot, connection: "connecting" };
      };
    },
    imageSource: (id) => images.get(id),
  };
}
