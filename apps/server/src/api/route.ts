import type { IncomingMessage } from "node:http";
import { parseEntity, type ApiError, type Role } from "@lucerna/schema";
import type { Client, ReadClient } from "../client.ts";
import type { Database } from "../database.ts";
import type { CheckPlayersKey } from "../players-key.ts";
import { StorageError, type Login } from "../storage/index.ts";
import type { Tables } from "../tables.ts";

export interface ApiOptions {
  database: Database;
  readClient: ReadClient;
  allowedOrigins: readonly string[];
  setupCode: string | undefined;
  /** The folder of the uploaded images, which already exists. */
  imageFolder: string;
  /** The campaigns open on some screen, which must know what a route changes. */
  tables: Pick<Tables, "reload" | "close" | "closePlayers" | "closePlayersOf" | "viewOfPlayers">;
  checkPlayersKey: CheckPlayersKey;
  /** Closes the sockets of sessions that ended. */
  endSockets: (loginIds: readonly string[]) => void;
}

/** One request to answer. */
export interface Exchange {
  request: IncomingMessage;
  client: Client;
  /** What the path has in the place of `:id`, or nothing. */
  id: string;
  /** The same for `:itemId`. */
  itemId: string;
  /** Reads the body. Fails with `invalid_message`. */
  body: <Body>(schema: Parameters<typeof parseEntity<Body>>[0]) => Body;
  /**
   * Who sent the request, read again from the database at every call. Fails if the session has ended
   * or the role is no longer enough, so call it after waiting for anything.
   */
  caller: () => Login;
}

export interface Answer {
  status: 200 | 201 | 204 | 304;
  body?: object;
  cookies?: string[];
  /** Instead of `body`: an open file, which is closed once sent. */
  file?: { descriptor: number; bytes: number };
  /** They win over those that every answer has. */
  headers?: Record<string, string>;
}

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `:id` stands for one id, and `:itemId` for the one of something inside it. */
  path: string;
  /** The roles that can call it, or `anyone`, even without a session. */
  access: "anyone" | readonly Role[];
  /** The body is not JSON: `run` reads it from the request. */
  readsBody?: true;
  run(exchange: Exchange): Answer | Promise<Answer>;
}

const STATUS: Record<ApiError["code"], number> = {
  invalid_message: 400,
  not_signed_in: 401,
  wrong_credentials: 401,
  forbidden: 403,
  wrong_origin: 403,
  wrong_password: 403,
  wrong_setup_code: 403,
  setup_not_configured: 403,
  not_found: 404,
  link_not_valid: 404,
  setup_done: 409,
  name_taken: 409,
  last_administrator: 409,
  request_too_large: 413,
  file_too_large: 413,
  unsupported_image: 415,
  animated_image: 415,
  image_too_large: 422,
  damaged_image: 422,
  too_many_attempts: 429,
  internal_error: 500,
  disk_full: 507,
};

/** Stops the work of a route and becomes its answer. */
export class Problem extends Error {
  readonly error: ApiError;

  constructor(error: ApiError) {
    super(error.code);
    this.error = error;
  }

  get status(): number {
    return STATUS[this.error.code];
  }
}

type PlainCode = {
  [Code in ApiError["code"]]: Record<string, never> extends Extract<
    ApiError,
    { code: Code }
  >["params"]
    ? Code
    : never;
}[ApiError["code"]];

/** For the codes without parameters. */
export const problem = (code: PlainCode) => new Problem({ code, params: {} });

export const notFound = (of: "user" | "campaign" | "file", id: string) =>
  new Problem({ code: "not_found", params: { of, id } });

/** Answers with `missing` when the storage does not find something, or finds it with another owner. */
export function orNotFound<Result>(missing: Problem, work: () => Result): Result {
  try {
    return work();
  } catch (error) {
    throw error instanceof StorageError && error.code === "not_found" ? missing : error;
  }
}
