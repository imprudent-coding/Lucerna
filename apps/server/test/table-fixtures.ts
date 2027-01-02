import {
  gmServerMessageSchema,
  type GmServerMessage,
  type PlayersView,
  type TableState,
} from "@lucerna/schema";
import { applyChanges } from "@lucerna/table";
import { expect, onTestFinished } from "vitest";
import { tableState } from "../../../packages/table/test/fixtures.ts";
import { openDatabase } from "../src/database.ts";
import { openReady, start, temporaryFolder, type Client } from "./helpers.ts";
import { otherState, PLAYERS_KEY, refOf, storeTable } from "./stored-tables.ts";

/** A server with the tables of two owners: `c1`, of `u1`, and `bob-c1`, of `bob-u1`. */
export async function startWithTables(options: Parameters<typeof start>[0] = {}) {
  const dataDir = options.dataDir ?? temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const ada = tableState();
  const bob = otherState("bob-");
  const cookie = storeTable(database, ada);
  const bobCookie = storeTable(database, bob, "bob-");
  const server = await start({ ...options, dataDir });
  return { ...server, dataDir, database, cookie, bobCookie, ada: refOf(ada), bob: refOf(bob) };
}

type Answer = Extract<GmServerMessage, { type: "accepted" | "rejected" }>;

export interface GmWindow extends Client {
  /** What the window shows, made as the page does. */
  state: TableState;
  revision: number;
  /** Sends a command, and waits for its answer. */
  run: (type: string, fields?: object) => Promise<Answer>;
  /** Waits until everything sent to this window before now has arrived. */
  settle: () => Promise<void>;
}

let requests = 0;

export async function openGm(port: number, cookie: string, campaignId = "c1"): Promise<GmWindow> {
  const client = await openReady(port, { cookie });
  const { socket } = client;
  const waiting = new Map<string, (answer: Answer) => void>();
  const run = (type: string, fields: object = {}) => {
    const requestId = `r${++requests}`;
    socket.send(JSON.stringify({ type, requestId, ...fields }));
    return new Promise<Answer>((resolve, reject) => {
      waiting.set(requestId, resolve);
      void client.closed.then((code) => reject(new Error(`Closed: ${code}`)));
    });
  };
  const window: GmWindow = {
    ...client,
    // Until the first message, which is the state.
    state: undefined as never,
    revision: -1,
    run,
    // Refused without doing anything, and the order of the messages is kept.
    settle: async () => void (await run("none")),
  };
  socket.on("message", () => {
    const message = gmServerMessageSchema.parse(client.received.at(-1));
    if (message.type === "state") Object.assign(window, message);
    if (message.type === "changes") {
      expect(message.revision).toBe(window.revision + 1);
      window.revision = message.revision;
      window.state = applyChanges(window.state, message.changes);
    }
    if (message.type === "accepted" || message.type === "rejected") {
      waiting.get(message.requestId)?.(message);
    }
  });
  socket.send(JSON.stringify({ type: "open_table", campaignId }));
  const first = (await client.next()) as GmServerMessage;
  if (first.type !== "state") throw new Error(`Unexpected message: ${first.type}`);
  return window;
}

export interface PlayersWindow extends Client {
  views: () => PlayersView[];
  settle: () => Promise<void>;
}

/** Without a login, as on another computer, unless there is a cookie. */
export async function openPlayers(
  port: number,
  { key = PLAYERS_KEY, cookie }: { key?: string; cookie?: string } = {},
): Promise<PlayersWindow> {
  const client = await openReady(port, {
    path: "/ws/players",
    ...(cookie !== undefined && { cookie }),
  });
  client.socket.send(JSON.stringify({ type: "open_players_screen", key }));
  await client.next();
  const messages = () => client.received as { type: string; view?: PlayersView }[];
  const errors = () => messages().filter(({ type }) => type === "error").length;
  return {
    ...client,
    views: () => messages().flatMap(({ view }) => view ?? []),
    settle: async () => {
      const before = errors();
      client.socket.send("anything");
      while (errors() === before) await new Promise((resolve) => client.socket.once("message", resolve)); // prettier-ignore
    },
  };
}
