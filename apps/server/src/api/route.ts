import type { IncomingMessage } from "node:http";
import { parseEntity, type ApiError, type Role } from "@lucerna/schema";
import type { Client, ReadClient } from "../client.ts";
import type { Database } from "../database.ts";
import type { Login } from "../storage/index.ts";

export interface ApiOptions {
  database: Database;
  readClient: ReadClient;
  allowedOrigins: readonly string[];
  setupCode: string | undefined;
  /** Closes the sockets of sessions that ended. */
  endSockets: (loginIds: readonly string[]) => void;
}

/** One request to answer. */
export interface Exchange {
  request: IncomingMessage;
  client: Client;
  /** What the path has in the place of `:id`, or nothing. */
  id: string;
  /** Reads the body. Fails with `invalid_message`. */
  body: <Body>(schema: Parameters<typeof parseEntity<Body>>[0]) => Body;
  /**
   * Who sent the request, read again from the database at every call. Fails if the session has ended
   * or the role is no longer enough, so call it after waiting for anything.
   */
  caller: () => Login;
}

export interface Answer {
  status: 200 | 201 | 204;
  body?: object;
  cookies?: string[];
}

export interface Route {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** `:id` stands for one id. */
  path: string;
  /** The roles that can call it, or `anyone`, even without a session. */
  access: "anyone" | readonly Role[];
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
  setup_done: 409,
  name_taken: 409,
  last_administrator: 409,
  request_too_large: 413,
  too_many_attempts: 429,
  internal_error: 500,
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

/** For the codes without parameters. */
export function problem(
  code: Exclude<ApiError["code"], "invalid_message" | "not_found" | "too_many_attempts">,
): Problem {
  return new Problem({ code, params: {} });
}

export const notFound = (of: "user" | "campaign", id: string) =>
  new Problem({ code: "not_found", params: { of, id } });
