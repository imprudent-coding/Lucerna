import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createApi } from "./api/index.ts";
import { createClientReader } from "./client.ts";
import { createHealthCheck, openDatabase } from "./database.ts";
import type { Config } from "./config.ts";
import { createRequestListener } from "./http.ts";
import { log } from "./log.ts";
import { attachSocket, type SocketLimits } from "./socket.ts";
import { hasAdministrator } from "./storage/index.ts";
import type { WebFile } from "./web-files.ts";

export interface RunningServer {
  port: number;
  /** Stops accepting, closes every connection, then the database. */
  close(): Promise<void>;
}

export async function startServer(
  config: Omit<Config, "production">,
  webFiles: ReadonlyMap<string, WebFile>,
  limits: Partial<SocketLimits> = {},
): Promise<RunningServer> {
  const database = openDatabase(config.dataDir);
  const { allowedOrigins, setupCode } = config;
  const readClient = createClientReader(config.trustedProxies);
  const server = createServer();
  const sockets = attachSocket(server, { database, readClient, allowedOrigins, limits });
  const api = createApi({
    database,
    readClient,
    allowedOrigins,
    setupCode,
    endSockets: sockets.end,
  });
  server.on(
    "request",
    createRequestListener({ webFiles, isHealthy: createHealthCheck(database), api }),
  );
  try {
    server.listen(config.port, config.host);
    await once(server, "listening");
    explainSetup(hasAdministrator(database), setupCode !== undefined);
  } catch (error) {
    await sockets.closeAll();
    database.close();
    throw error;
  }

  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      const closed = once(server, "close");
      server.close();
      await sockets.closeAll();
      server.closeAllConnections();
      await closed;
      database.close();
    },
  };
}

function explainSetup(done: boolean, hasCode: boolean): void {
  if (done) return;
  if (hasCode) log.info("No administrator yet: open the interface and use the setup code");
  else {
    log.warn(
      "No administrator yet, and nobody can sign in: set LUCERNA_SETUP_CODE to a long random text, start again and open the interface",
    );
  }
}
