import path from "node:path";
import { readConfig, type Config } from "./config.ts";
import { log } from "./log.ts";
import { startServer } from "./server.ts";
import { loadWebFiles } from "./web-files.ts";

/** The same from `src` and from `dist`. */
const WEB_FOLDER = path.join(import.meta.dirname, "../../web/dist");

async function main(config: Config): Promise<void> {
  const webFiles = loadWebFiles(WEB_FOLDER);
  if (webFiles.size === 0) {
    const problem = "The interface is not built: run pnpm build";
    if (config.production) throw new Error(problem);
    log.warn(problem);
  }

  const server = await startServer(config, webFiles);
  log.info("Server started", { host: config.host, port: server.port, dataDir: config.dataDir });

  let stopping = false;
  const stop = (signal: string) => {
    if (stopping) return;
    stopping = true;
    log.info("Server stopping", { signal });
    server.close().then(() => {
      log.info("Server stopped");
      process.exit(0);
    }, fail);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

function fail(error: unknown): void {
  log.error(describe(error));
  process.exit(1);
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause ? `${error.message}. Cause: ${describe(error.cause)}` : error.message;
}

const result = readConfig(process.env);
if (result.ok) main(result.config).catch(fail);
else {
  for (const problem of result.problems) log.error(problem);
  process.exitCode = 1;
}
