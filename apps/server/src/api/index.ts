import { createReadStream } from "node:fs";
import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import { parseEntity } from "@lucerna/schema";
import { isOriginAllowed } from "../client.ts";
import { isDiskFull } from "../database.ts";
import { pathOf, send, sendHead } from "../http.ts";
import { log } from "../log.ts";
import { BusyError } from "../passwords.ts";
import { findLogin } from "../storage/index.ts";
import { accountRoutes } from "./accounts.ts";
import { campaignRoutes } from "./campaigns.ts";
import { readSessionToken } from "./cookies.ts";
import { imageRoutes } from "./images.ts";
import { playersLinkRoutes } from "./players-links.ts";
import {
  Problem,
  problem,
  type Answer,
  type ApiOptions,
  type Exchange,
  type Route,
} from "./route.ts";
import { userRoutes } from "./users.ts";

const MAX_BODY_BYTES = 16 * 1024;
/** How long to wait when there are too many passwords to check. */
const BUSY_SECONDS = 5;

export const createRoutes = (options: ApiOptions): Route[] => [
  ...accountRoutes(options),
  ...userRoutes(options),
  ...campaignRoutes(options),
  ...imageRoutes(options),
  ...playersLinkRoutes(options),
];

export function createApi(options: ApiOptions): RequestListener {
  const routes = createRoutes(options).map((route) => ({
    ...route,
    pattern: new RegExp(`^${route.path.replace(/:\w+/g, "([A-Za-z0-9_-]{1,100})")}$`),
  }));

  return (request, response) => {
    const pathname = pathOf(request);
    const matching = routes.filter(({ pattern }) => pattern.test(pathname));
    const route = matching.find(({ method }) => method === request.method);
    if (!route) {
      const methods = matching.map(({ method }) => method).join(", ");
      const headers = { "Cache-Control": "no-store" };
      if (methods === "") return send(response, 404, headers, "");
      return send(response, 405, { ...headers, Allow: methods }, "");
    }
    const [, id = "", itemId = ""] = route.pattern.exec(pathname) ?? [];
    answer(options, route, { id, itemId }, request).then(
      (result) => {
        const headers = { "Set-Cookie": result.cookies ?? [], ...result.headers };
        if (result.file) replyFile(response, result.status, result.file, headers);
        else reply(response, result.status, result.body, headers);
      },
      (error: unknown) => replyProblem(response, toProblem(error, route)),
    );
  };
}

async function answer(
  options: ApiOptions,
  route: Route,
  ids: Pick<Exchange, "id" | "itemId">,
  request: IncomingMessage,
): Promise<Answer> {
  const client = options.readClient(request);
  if (route.method !== "GET" && !isSameSite(request, options.allowedOrigins, client.secure)) {
    log.warn("Request refused: wrong origin. Behind a proxy, check LUCERNA_ALLOWED_ORIGINS");
    throw problem("wrong_origin");
  }
  const text = route.method === "GET" || route.readsBody ? "" : await readBody(request);

  const caller = () => {
    const token = readSessionToken(request, client.secure);
    const login = token === undefined ? undefined : findLogin(options.database, token);
    if (!login) throw problem("not_signed_in");
    if (route.access !== "anyone" && !route.access.includes(login.user.role)) {
      throw problem("forbidden");
    }
    return login;
  };
  // Before looking at the body: strangers learn nothing about what is valid.
  if (route.access !== "anyone") caller();

  return route.run({
    request,
    client,
    ...ids,
    caller,
    body(schema) {
      const result = parseEntity(schema, parseJson(text));
      if (result.ok) return result.entity;
      const { errors, truncated } = result;
      throw new Problem({ code: "invalid_message", params: { errors, truncated } });
    },
  });
}

/** `Sec-Fetch-Site` is missing in old browsers, and over HTTP to another computer. */
function isSameSite(request: IncomingMessage, allowed: readonly string[], secure: boolean) {
  const site = request.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return false;
  return isOriginAllowed(request, allowed, secure);
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        request.pause();
        reject(problem("request_too_large"));
      } else chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString()));
    request.on("error", reject);
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Not an object, so every schema refuses it.
    return null;
  }
}

/** Everything that fails becomes an answer: an error that nobody catches stops the process. */
function toProblem(error: unknown, { method, path }: Route): Problem {
  if (error instanceof Problem) return error;
  if (error instanceof BusyError) {
    return new Problem({ code: "too_many_attempts", params: { seconds: BUSY_SECONDS } });
  }
  if (!isDisconnection(error)) {
    log.error("A request failed", { route: `${method} ${path}`, cause: String(error) });
  }
  // The page explains this status to the GM.
  if (isDiskFull(error)) return new Problem({ code: "internal_error", params: {} }, 507);
  return problem("internal_error");
}

const isDisconnection = (error: unknown) =>
  error instanceof Error &&
  "code" in error &&
  (error.code === "ECONNRESET" || error.code === "ERR_STREAM_PREMATURE_CLOSE");

function replyProblem(response: ServerResponse, { error, status }: Problem): void {
  const headers: Record<string, string> = {};
  if (error.code === "too_many_attempts") headers["Retry-After"] = String(error.params.seconds);
  // The rest of the body is not read.
  if (error.code === "request_too_large") headers.Connection = "close";
  reply(response, status, { error }, headers);
}

function reply(
  response: ServerResponse,
  status: number,
  body: object | undefined,
  headers: Record<string, string | string[]>,
): void {
  const type = { "Content-Type": "application/json; charset=utf-8" };
  const all = { ...(body && type), "Cache-Control": "no-store", ...headers };
  send(response, status, all, body ? JSON.stringify(body) : "");
}

function replyFile(
  response: ServerResponse,
  status: number,
  { descriptor, bytes }: NonNullable<Answer["file"]>,
  headers: Record<string, string | string[]>,
): void {
  sendHead(response, status, { ...headers, "Content-Length": String(bytes) });
  // On a failure the connection is cut, so the browser knows that the file is not complete.
  pipeline(createReadStream("", { fd: descriptor }), response).catch((error: unknown) => {
    if (!isDisconnection(error)) log.error("A file was not sent", { cause: String(error) });
  });
}
