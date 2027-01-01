import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHealthCheck, openDatabase } from "./database.ts";
import type { Config } from "./config.ts";
import { createRequestListener } from "./http.ts";
import { attachSocket, type SocketLimits } from "./socket.ts";
import type { WebFile } from "./web-files.ts";

export interface RunningServer {
  port: number;
  /** Stops accepting, closes every connection, then the database. */
  close(): Promise<void>;
}

export async function startServer(
  config: Pick<Config, "host" | "port" | "dataDir" | "allowedOrigins">,
  webFiles: ReadonlyMap<string, WebFile>,
  limits: Partial<SocketLimits> = {},
): Promise<RunningServer> {
  const database = openDatabase(config.dataDir);
  const server = createServer(
    createRequestListener({ webFiles, isHealthy: createHealthCheck(database) }),
  );
  const closeSockets = attachSocket(server, { allowedOrigins: config.allowedOrigins, limits });
  try {
    server.listen(config.port, config.host);
    await once(server, "listening");
  } catch (error) {
    await closeSockets();
    database.close();
    throw error;
  }

  return {
    port: (server.address() as AddressInfo).port,
    close: async () => {
      const closed = once(server, "close");
      server.close();
      await closeSockets();
      server.closeAllConnections();
      await closed;
      database.close();
    },
  };
}
