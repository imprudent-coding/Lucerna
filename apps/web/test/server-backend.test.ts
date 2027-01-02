import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createServerBackend } from "../src/backend/server-backend.ts";

// Two windows of one browser, which have the same cookie.

const users = new Map(["ada", "gigi"].map((id) => [id, { id, name: id, role: "gm" }]));
/** Who the cookie belongs to. */
let cookie: string | null = null;
let calls: string[] = [];
let pages: EventTarget[] = [];

const serve: typeof fetch = (input, init) => {
  const path = input as string;
  calls.push(`${init?.method} ${path} as ${cookie}`);
  const user = users.get(cookie ?? "");
  const answer = () => {
    if (path === "/api/login") {
      cookie = (JSON.parse(init?.body as string) as { name: string }).name;
      return Response.json({ user: users.get(cookie) });
    }
    if (!user) return Response.json({ error: { code: "not_signed_in", params: {} } }, { status: 401 }); // prettier-ignore
    if (path === "/api/me") return Response.json({ user });
    if (path === "/api/logout") cookie = null;
    return new Response(null, { status: 204 });
  };
  return Promise.resolve(answer());
};

/** A window, whose channel can be cut to have only the check before each request. */
async function openWindow({ isDeaf = false } = {}) {
  const page = Object.assign(new EventTarget(), { visibilityState: "visible" });
  pages.push(page);
  vi.stubGlobal("document", page);
  const channels: BroadcastChannel[] = [];
  const Real = BroadcastChannel;
  vi.stubGlobal(
    "BroadcastChannel",
    class extends Real {
      constructor(name: string) {
        super(isDeaf ? `${name}-nobody` : name);
        channels.push(this);
      }
    },
  );
  const backend = createServerBackend({ fetch: serve });
  vi.stubGlobal("BroadcastChannel", Real);
  close.push(() => channels.forEach((channel) => channel.close()));
  const ends = vi.fn();
  backend.onSessionEnd(ends);
  await backend.requests.getCurrentUser();
  return { ...backend, ends, page };
}
let close: (() => void)[] = [];

beforeEach(() => {
  cookie = "ada";
  calls = [];
  pages = [];
  close = [];
});
afterEach(() => {
  for (const end of close) end();
  vi.unstubAllGlobals();
});

const gigi = { name: "gigi", password: "any" };
const codeOf = (result: { ok: boolean; error?: { code: string } }) => result.error?.code;

test("the other windows learn at once that someone else logged in, or out", async () => {
  const first = await openWindow();
  const second = await openWindow();
  await second.requests.logIn(gigi);
  await vi.waitFor(() => expect(first.ends.mock.calls).toEqual([["replaced"]]));
  expect(second.ends).not.toHaveBeenCalled();
  await first.requests.getCurrentUser();
  await second.requests.logOut();
  await vi.waitFor(() => expect(first.ends).toHaveBeenLastCalledWith("ended"));
});

test("no request is made as someone else than the page shows", async () => {
  for (const act of ["deleteCampaign", "logOut", "logOutEverywhere", "uploadImage"] as const) {
    cookie = "ada";
    const first = await openWindow({ isDeaf: true });
    cookie = "gigi";
    calls = [];
    const result =
      act === "deleteCampaign"
        ? await first.requests.deleteCampaign("c1")
        : act === "uploadImage"
          ? await first.requests.uploadImage("c1", "map", new Blob(["x"]))
          : await first.requests[act]();
    expect(codeOf(result)).toBe("cancelled");
    expect(calls).toEqual(["GET /api/me as gigi"]);
    expect(first.ends.mock.calls).toEqual([["replaced"]]);
    // The page has not loaded the new user yet.
    expect(codeOf(await first.requests.deleteCampaign("c1"))).toBe("not_signed_in");
    await first.requests.getCurrentUser();
    expect(codeOf(await first.requests.deleteCampaign("c1"))).toBeUndefined();
  }
});

test("a window that becomes visible checks who is logged in", async () => {
  const { ends, page } = await openWindow({ isDeaf: true });
  page.dispatchEvent(new Event("visibilitychange"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(ends).not.toHaveBeenCalled();
  cookie = "gigi";
  page.dispatchEvent(new Event("visibilitychange"));
  await vi.waitFor(() => expect(ends.mock.calls).toEqual([["replaced"]]));
});

test("the table of a user does not come back as someone else", async () => {
  const sockets: (EventTarget & { close: () => void })[] = [];
  vi.stubGlobal("location", { href: "http://lucerna.test/" });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal(
    "WebSocket",
    class extends EventTarget {
      constructor() {
        super();
        sockets.push(this);
      }
      send() {}
      close() {}
    },
  );
  const { ends, page, ...backend } = await openWindow({ isDeaf: true });
  vi.stubGlobal("document", page);
  const table = backend.openGmTable("c1");
  const leave = table.subscribe(() => {});
  sockets[0]?.dispatchEvent(new Event("open"));
  cookie = "gigi";
  // The login of Gigi ended the session that the browser had.
  sockets[0]?.dispatchEvent(Object.assign(new Event("close"), { code: 4001 }));
  await vi.waitFor(() => expect(table.getSnapshot().connection).toBe("closed"));
  expect(ends.mock.calls[0]).toEqual(["replaced"]);
  expect(sockets).toHaveLength(1);
  leave();
});
