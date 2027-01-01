import { tableState } from "../../../packages/table/test/fixtures.ts";
import { openDatabase } from "../src/database.ts";
import { startServer } from "../src/server.ts";
import { listCampaigns } from "../src/storage/index.ts";
import { PLAYERS_KEY, refOf, storeTable } from "./stored-tables.ts";

// The server as a program of its own, which the tests of the browser client can kill. Unlike the
// real one, it has a campaign and a key for its players' screen. Arguments: data folder and port.
// It prints the port, and the cookie of the GM the first time.

const [dataDir = "", port = "0"] = process.argv.slice(2);
const ref = refOf(tableState());

const database = openDatabase(dataDir);
const isNew = listCampaigns(database, ref.ownerId).entities.length === 0;
const cookie = isNew ? storeTable(database, tableState()) : undefined;
database.close();

const server = await startServer(
  {
    host: "127.0.0.1",
    port: Number(port),
    dataDir,
    allowedOrigins: [],
    setupCode: undefined,
    trustedProxies: [],
  },
  new Map(),
  { findPlayersCampaign: (key) => (key === PLAYERS_KEY ? ref : undefined) },
);
process.stdout.write(`${JSON.stringify({ port: server.port, cookie })}\n`);
