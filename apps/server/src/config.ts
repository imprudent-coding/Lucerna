import path from "node:path";
import { MAX_SETUP_CODE_LENGTH } from "@lucerna/schema";
import { isProxy } from "./client.ts";

export interface Config {
  production: boolean;
  host: string;
  port: number;
  /** Absolute path of the folder that holds all the data. */
  dataDir: string;
  /** The only origins that can open a socket. Empty: only the one the page was served from. */
  allowedOrigins: readonly string[];
  /** Needed to create the first administrator, and useless after that. */
  setupCode: string | undefined;
  /** Addresses and CIDR ranges whose `X-Forwarded-*` headers are true. */
  trustedProxies: readonly string[];
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] };

const DEFAULT_PORT = 3000;
const MIN_SETUP_CODE_LENGTH = 12;

/** Reads every setting before answering, so that all the problems are reported together. */
export function readConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult {
  const problems: string[] = [];
  // An empty variable counts as absent, because Docker Compose sets those it does not find to "".
  const read = (name: string) => env[name]?.trim() || undefined;

  const production = read("NODE_ENV") === "production";

  const portText = read("LUCERNA_PORT") ?? String(DEFAULT_PORT);
  const port = Number(portText);
  if (!/^\d{1,5}$/.test(portText) || port > 65_535) {
    problems.push(`LUCERNA_PORT must be a number from 0 to 65535, not "${portText}"`);
  }

  const allowedOrigins: string[] = [];
  for (const text of (read("LUCERNA_ALLOWED_ORIGINS") ?? "").split(",")) {
    const entry = text.trim();
    if (entry === "") continue;
    const origin = parseOrigin(entry);
    if (origin) allowedOrigins.push(origin);
    else {
      problems.push(
        `LUCERNA_ALLOWED_ORIGINS must list addresses such as https://table.example.com, without a path, separated by commas, not "${entry}"`,
      );
    }
  }

  const setupCode = read("LUCERNA_SETUP_CODE");
  if (
    setupCode !== undefined &&
    (setupCode.length < MIN_SETUP_CODE_LENGTH || setupCode.length > MAX_SETUP_CODE_LENGTH)
  ) {
    // Without the code, because this goes in the log.
    problems.push(
      `LUCERNA_SETUP_CODE must have from ${MIN_SETUP_CODE_LENGTH} to ${MAX_SETUP_CODE_LENGTH} characters`,
    );
  }

  const trustedProxies = (read("LUCERNA_TRUSTED_PROXIES") ?? "")
    .split(",")
    .map((text) => text.trim())
    .filter((text) => text !== "");
  for (const entry of trustedProxies) {
    if (isProxy(entry)) continue;
    problems.push(
      `LUCERNA_TRUSTED_PROXIES must list addresses or ranges such as 172.18.0.0/16, separated by commas, not "${entry}"`,
    );
  }

  if (problems.length > 0) return { ok: false, problems };
  return {
    ok: true,
    config: {
      production,
      host: read("LUCERNA_HOST") ?? (production ? "0.0.0.0" : "127.0.0.1"),
      port,
      dataDir: path.resolve(read("LUCERNA_DATA_DIR") ?? (production ? "/data" : "./data")),
      allowedOrigins,
      setupCode,
      trustedProxies,
    },
  };
}

function parseOrigin(text: string): string | undefined {
  const url = URL.parse(text);
  if (!url || !/^https?:$/.test(url.protocol)) return undefined;
  // True only if there is nothing but the origin: no path, query, user name or password.
  return url.href === `${url.origin}/` ? url.origin : undefined;
}
