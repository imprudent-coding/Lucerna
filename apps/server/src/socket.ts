import { STATUS_CODES, type IncomingMessage, type Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  parseHello,
  PROTOCOL_VERSION,
  type PlayersServerMessage,
  type ProtocolError,
} from "@lucerna/schema";
import { WebSocketServer, type RawData, type ServerOptions, type WebSocket } from "ws";
import { pathOf } from "./http.ts";
import { log } from "./log.ts";

export const SOCKET_PATH = "/ws";

const LIMITS = {
  /** Enough for the largest command, a new turn order of 500 creatures. */
  maxMessageBytes: 64 * 1024,
  maxConnections: 100,
  helloTimeoutMs: 5_000,
  /** A connection that does not answer a ping before the next one is dropped. */
  heartbeatMs: 30_000,
  /** Answers waiting for a client that does not read them. */
  maxBufferedBytes: 1024 * 1024,
  /** How long a client has to answer when the server closes the connection. */
  closeTimeoutMs: 1_000,
};
export type SocketLimits = typeof LIMITS;

/** Standard close codes of WebSocket. `ws` sends 1009 by itself for a message that is too big. */
const GOING_AWAY = 1001;
const POLICY_VIOLATION = 1008;

/** Accepts sockets on the server. The result closes them all, within `closeTimeoutMs`. */
export function attachSocket(
  server: Server,
  options: { allowedOrigins: readonly string[]; limits?: Partial<SocketLimits> },
): () => Promise<void> {
  const limits = { ...LIMITS, ...options.limits };
  // `closeTimeout` is missing from the types of `ws`.
  const socketOptions: ServerOptions & { closeTimeout: number } = {
    noServer: true,
    maxPayload: limits.maxMessageBytes,
    closeTimeout: limits.closeTimeoutMs,
  };
  const sockets = new WebSocketServer(socketOptions);
  const waitingForPong = new WeakSet<WebSocket>();
  let closing = false;

  server.on("upgrade", (request, stream, head) => {
    if (pathOf(request) !== SOCKET_PATH) return refuseUpgrade(stream, 404);
    if (closing) return refuseUpgrade(stream, 503);
    if (!isOriginAllowed(request, options.allowedOrigins)) {
      log.warn("Socket refused: wrong origin. Behind a proxy, check LUCERNA_ALLOWED_ORIGINS");
      return refuseUpgrade(stream, 403);
    }
    if (sockets.clients.size >= limits.maxConnections) {
      log.warn("Socket refused: too many connections", { limit: limits.maxConnections });
      return refuseUpgrade(stream, 503);
    }
    sockets.handleUpgrade(request, stream, head, (socket) => {
      socket.on("pong", () => waitingForPong.delete(socket));
      // `ws` closes the connection after an error, which is always a fault of the client.
      socket.on("error", () => {});
      talk(socket, limits);
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (waitingForPong.has(socket)) socket.terminate();
      else {
        waitingForPong.add(socket);
        socket.ping();
      }
    }
  }, limits.heartbeatMs);

  return async () => {
    closing = true;
    clearInterval(heartbeat);
    const open = [...sockets.clients];
    const closed = open.map((socket) => new Promise((resolve) => socket.once("close", resolve)));
    for (const socket of open) socket.close(GOING_AWAY);
    const timer = setTimeout(() => {
      for (const socket of open) socket.terminate();
    }, limits.closeTimeoutMs);
    await Promise.all(closed);
    clearTimeout(timer);
  };
}

/**
 * There are no accounts yet, so every client has the least of the roles, `players_screen`, whatever
 * it says about itself. That role can send no command: what follows the hello is refused without
 * being read.
 */
function talk(socket: WebSocket, limits: SocketLimits): void {
  const send = (message: PlayersServerMessage) => {
    if (socket.bufferedAmount > limits.maxBufferedBytes) socket.terminate();
    else socket.send(JSON.stringify(message));
  };
  const refuseHello = (error: HelloError) => {
    clearTimeout(timer);
    socket.off("message", onHello);
    send({ type: "error", error });
    socket.close(POLICY_VIOLATION);
  };
  const onHello = (data: RawData, isBinary: boolean) => {
    const result = parseHello(isBinary ? undefined : parseJson(data));
    if (!result.ok) return refuseHello(result.error as HelloError);
    clearTimeout(timer);
    socket.off("message", onHello);
    socket.on("message", () => send({ type: "error", error: { code: "forbidden", params: {} } }));
    send({ type: "welcome", protocolVersion: PROTOCOL_VERSION });
  };

  const timer = setTimeout(() => {
    refuseHello({ code: "hello_expected", params: {} });
    // Without waiting for an answer: a silent client must not keep its place.
    socket.terminate();
  }, limits.helloTimeoutMs);
  socket.on("close", () => clearTimeout(timer));
  socket.on("message", onHello);
}

/** The errors of `parseHello`. */
type HelloError = Extract<
  ProtocolError,
  { code: "unsupported_protocol_version" | "hello_expected" }
>;

function parseJson(data: RawData): unknown {
  try {
    // Messages are single buffers, as `binaryType` has its default value.
    return JSON.parse((data as Buffer).toString()) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Browsers let any site open a socket to any address, but they always tell which site it is. The
 * `Host` header is the one of the page only if the proxy, when there is one, leaves it unchanged.
 */
function isOriginAllowed({ headers }: IncomingMessage, allowed: readonly string[]): boolean {
  const origin = URL.parse(headers.origin ?? "");
  if (!origin) return false;
  if (allowed.length > 0) return allowed.includes(origin.origin);
  return origin.host !== "" && origin.host === headers.host?.toLowerCase();
}

function refuseUpgrade(stream: Duplex, status: 403 | 404 | 503): void {
  stream.on("error", () => {});
  stream.once("finish", () => stream.destroy());
  stream.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}
