import type { PublicUser } from "@lucerna/schema";
import type { Backend, Requests, Result, SessionEndReason } from "./backend.ts";
import { createHttpRequests } from "./http-requests.ts";
import { createServerTables } from "./server-tables.ts";

/** The server that this page comes from. */
export function createServerBackend(options: { fetch?: typeof fetch } = {}): Backend {
  const listeners = new Set<(reason: SessionEndReason) => void>();
  const end = (reason: SessionEndReason) => {
    shownId = null;
    for (const listener of [...listeners]) listener(reason);
  };

  /**
   * Who this page shows. The cookie is the same for all the windows of a browser, and another window
   * can log in as someone else: see docs/decisions/0016.
   */
  let shownId: string | null = null;
  const windows = new BroadcastChannel("lucerna.login");
  windows.onmessage = ({ data }: MessageEvent<string | null>) => {
    if (data !== shownId) end(data === null ? "ended" : "replaced");
  };
  const show = (id: string | null) => {
    shownId = id;
    windows.postMessage(id);
  };

  const confirmUser = async (): Promise<Result> => {
    const id = shownId;
    if (id === null) return { ok: false, error: { code: "not_signed_in", params: {} } };
    const current = await requests.getCurrentUser();
    if (!current.ok) return current;
    if (shownId === id && current.value?.id === id) return { ok: true, value: undefined };
    if (shownId === id) end(current.value ? "replaced" : "ended");
    const code = current.value ? "cancelled" : "not_signed_in";
    return { ok: false, error: { code, params: {} } };
  };

  const requests = createHttpRequests({
    ...options,
    confirmUser,
    onSessionEnd: () => end("ended"),
  });
  const logIn = async (answer: Promise<Result<PublicUser>>) => {
    const result = await answer;
    if (result.ok) show(result.value.id);
    return result;
  };
  const logOut = async (send: () => Promise<Result>) => {
    const user = await confirmUser();
    if (!user.ok) return user;
    const result = await send();
    if (result.ok) show(null);
    return result;
  };
  const tables = createServerTables({
    isSignedIn: async () => {
      const user = await confirmUser();
      if (user.ok) return true;
      const { code } = user.error;
      return code === "not_signed_in" || code === "cancelled" ? false : undefined;
    },
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && shownId !== null) void confirmUser();
  });

  return {
    requests: {
      ...requests,
      setUp: (input) => logIn(requests.setUp(input)),
      logIn: (input) => logIn(requests.logIn(input)),
      logOut: () => logOut(() => requests.logOut()),
      logOutEverywhere: () => logOut(() => requests.logOutEverywhere()),
      getCurrentUser: async () => {
        const result = await requests.getCurrentUser();
        if (result.ok) shownId = result.value?.id ?? null;
        return result;
      },
    } satisfies Requests,
    openGmTable: tables.openGmTable,
    openPlayersTable: tables.openPlayersTable,
    onSessionEnd(listener) {
      const entry: typeof listener = (reason) => listener(reason);
      const forgetTables = tables.onSessionEnd(entry);
      listeners.add(entry);
      return () => {
        forgetTables();
        listeners.delete(entry);
      };
    },
  };
}
