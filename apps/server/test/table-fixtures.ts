import {
  gmServerMessageSchema,
  tableStateSchema,
  type GmServerMessage,
  type PlayersView,
  type TableState,
} from "@lucerna/schema";
import { applyChanges } from "@lucerna/table";
import { expect, onTestFinished } from "vitest";
import { IMAGES, tableState } from "../../../packages/table/test/fixtures.ts";
import { openDatabase, type Database } from "../src/database.ts";
import {
  createCampaign,
  createImage,
  createLogin,
  createUser,
  saveChanges,
  type CampaignRef,
} from "../src/storage/index.ts";
import { openReady, start, temporaryFolder, type Client } from "./helpers.ts";

const OWN_IDS =
  /"(c1|u1|ss1|s\d|t\d|t-[a-z\d-]+|hero|guard|boss|mt1|map-[a-z\d]+|look-\d|curtain)"(?!:)/g;

/** The table of the fixtures, with other ids. */
export function otherState(prefix: string): TableState {
  const json = JSON.stringify(tableState()).replace(OWN_IDS, `"${prefix}$1"`);
  return tableStateSchema.parse(JSON.parse(json));
}

export const refOf = ({ campaign }: TableState): CampaignRef => ({
  ownerId: campaign.ownerId,
  campaignId: campaign.id,
});

/** Stores the whole table, with its owner and its images, and signs the owner in. Returns the cookie. */
export function storeTable(database: Database, state: TableState, imagePrefix = ""): string {
  const ref = refOf(state);
  const { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations } = state;
  const { ownerId: id } = ref;
  createUser(database, { id, name: id, role: "gm", disabled: false, passwordHash: "none" });
  const empty = { ...session, initiative: [] };
  for (const key of ["sceneId", "framing", "turn"] as const) delete empty[key];
  createCampaign(database, { ...campaign, tips: [] }, empty);
  for (const [name, size] of Object.entries(IMAGES)) {
    const file = { kind: "map", format: "jpeg", name: "", bytes: 1 } as const;
    const image = { id: imagePrefix + name, campaignId: campaign.id, ...file, ...size };
    createImage(database, ref, image);
  }
  const all = { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations };
  saveChanges(database, ref, 0, all);
  return `lucerna_session=${createLogin(database, id)}`;
}

/** The key that the tests use for the players' screen of Ada's campaign. */
export const PLAYERS_KEY = "ada-players";

/** A server with the tables of two owners: `c1`, of `u1`, and `bob-c1`, of `bob-u1`. */
export async function startWithTables(options: Parameters<typeof start>[0] = {}) {
  const dataDir = options.dataDir ?? temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const ada = tableState();
  const bob = otherState("bob-");
  const cookie = storeTable(database, ada);
  const bobCookie = storeTable(database, bob, "bob-");
  const findPlayersCampaign = (key: string) => (key === PLAYERS_KEY ? refOf(ada) : undefined);
  const server = await start({ findPlayersCampaign, ...options, dataDir });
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

export async function openPlayers(port: number, cookie: string): Promise<PlayersWindow> {
  const client = await openReady(port, { cookie });
  client.socket.send(JSON.stringify({ type: "open_players_screen", key: PLAYERS_KEY }));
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
