import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

const MAIN = path.resolve(import.meta.dirname, "../../apps/server/dist/main.js");
const HOST = "127.0.0.1";

/** The built server, as a process of its own, with a data folder that starts empty. */
export class Server {
  readonly setupCode = randomBytes(16).toString("hex");
  readonly address: string;
  /** What it wrote, from all its starts. */
  log = "";
  readonly #port: number;
  readonly #dataDir: string;
  #process: ChildProcess | null = null;

  static async create(): Promise<Server> {
    const dataDir = await mkdtemp(path.join(tmpdir(), "lucerna-browser-test-"));
    const server = new Server(await findPort(), dataDir);
    await server.start();
    return server;
  }

  private constructor(port: number, dataDir: string) {
    this.#port = port;
    this.#dataDir = dataDir;
    this.address = `http://${HOST}:${port}/`;
  }

  /** Ends when it can answer. The data are those that the last run left. */
  async start(): Promise<void> {
    const child = spawn(process.execPath, [MAIN], {
      // Nothing of this computer reaches it.
      env: {
        NODE_ENV: "production",
        LUCERNA_HOST: HOST,
        LUCERNA_PORT: String(this.#port),
        LUCERNA_DATA_DIR: this.#dataDir,
        LUCERNA_SETUP_CODE: this.setupCode,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    this.#process = child;
    let started = "";
    await new Promise<void>((resolve, reject) => {
      const read = (chunk: Buffer) => {
        this.log += chunk.toString();
        started += chunk.toString();
        if (started.includes('"Server started"')) resolve();
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.once("error", reject);
      child.once("exit", () => reject(new Error(`The server did not start:\n${started}`)));
    });
  }

  /** As when the power goes: the server cannot save or say anything. */
  async kill(): Promise<void> {
    const child = this.#process;
    this.#process = null;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exit = once(child, "exit");
    child.kill("SIGKILL");
    await exit;
  }

  async remove(): Promise<void> {
    await this.kill();
    await rm(this.#dataDir, { recursive: true, force: true });
  }
}

/**
 * Below the ports that the system gives to outgoing connections: while the server is stopped, one of
 * them could take its port.
 */
async function findPort(): Promise<number> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const port = randomInt(20_000, 30_000);
    const probe = createServer();
    const isFree = await new Promise<boolean>((resolve) => {
      probe.once("error", () => resolve(false));
      probe.listen(port, HOST, () => probe.close(() => resolve(true)));
    });
    if (isFree) return port;
  }
  throw new Error("No free port was found");
}
