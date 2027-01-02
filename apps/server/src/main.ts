import path from "node:path";
import { readConfig, type Config } from "./config.ts";
import { log } from "./log.ts";
import { resetPassword } from "./reset-password.ts";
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

/** Returns what went wrong. */
async function runCommand(dataDir: string, command: string, words: string[]): Promise<string[]> {
  try {
    if (command !== "reset-password") throw new Error(`There is no command "${command}"`);
    await resetPassword(dataDir, words, process.stdin, process.stderr);
    return [];
  } catch (error) {
    return [describe(error)];
  }
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.cause ? `${error.message}. Cause: ${describe(error.cause)}` : error.message;
}

const result = readConfig(process.env);
const [command, ...words] = process.argv.slice(2);
if (command !== undefined) {
  // For a person at the terminal, so without the format of the log.
  const problems = result.ok
    ? await runCommand(result.config.dataDir, command, words)
    : result.problems;
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  if (problems.length > 0) process.exitCode = 1;
} else if (result.ok) main(result.config).catch(fail);
else {
  for (const problem of result.problems) log.error(problem);
  process.exitCode = 1;
}
