import type { IncomingMessage, RequestListener, ServerResponse } from "node:http";
import type { ProtocolError } from "@lucerna/schema";
import type { WebFile } from "./web-files.ts";

/**
 * `data:` is for the empty icon of the page. Without `unsafe-eval`, PixiJS needs its module
 * `pixi.js/unsafe-eval`. `connect-src 'self'` includes the socket.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const SECURITY_HEADERS = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};

const UNHEALTHY: ProtocolError = { code: "internal_error", params: {} };

export function createRequestListener(options: {
  webFiles: ReadonlyMap<string, WebFile>;
  isHealthy: () => boolean;
  /** Answers the paths that start with `/api/`. */
  api: RequestListener;
}): RequestListener {
  return (request, response) => {
    const pathname = pathOf(request);
    if (pathname.startsWith("/api/")) return options.api(request, response);

    const reply = (status: number, headers: Record<string, string>, body: Buffer | string) =>
      send(response, status, headers, body);

    // Node leaves out the body of the answer to a HEAD.
    if (request.method !== "GET" && request.method !== "HEAD") {
      return reply(405, { Allow: "GET, HEAD" }, "");
    }

    if (pathname === "/health") {
      const healthy = options.isHealthy();
      return reply(
        healthy ? 200 : 503,
        { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
        JSON.stringify(healthy ? { status: "ok" } : { status: "error", error: UNHEALTHY }),
      );
    }

    const file = options.webFiles.get(pathname);
    if (!file) return reply(404, { "Cache-Control": "no-store" }, "");
    reply(200, { "Content-Type": file.type, "Cache-Control": file.cacheControl }, file.content);
  };
}

export function send(
  response: ServerResponse,
  status: number,
  headers: Record<string, string | string[]>,
  body: Buffer | string,
): void {
  // An answer 204 or 304 has no body, and must not say how long it is.
  const hasBody = status !== 204 && status !== 304;
  sendHead(response, status, {
    ...headers,
    ...(hasBody && { "Content-Length": String(Buffer.byteLength(body)) }),
  });
  response.end(body);
}

/** The status and the headers only: the caller sends the body. */
export function sendHead(
  response: ServerResponse,
  status: number,
  headers: Record<string, string | string[]>,
): void {
  response.writeHead(status, { ...SECURITY_HEADERS, ...headers });
}

/** The path as it was sent, neither decoded nor normalized. */
export function pathOf(request: IncomingMessage): string {
  return (request.url ?? "").replace(/\?.*$/s, "");
}
