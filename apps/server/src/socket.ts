import { STATUS_CODES, type Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  parseHello,
  PROTOCOL_VERSION,
  SESSION_ENDED,
  type PlayersServerMessage,
  type ProtocolError,
} from "@lucerna/schema";
import { WebSocketServer, type RawData, type ServerOptions, type WebSocket } from "ws";
import { readSessionToken } from "./api/cookies.ts";
import { isOriginAllowed, type ReadClient } from "./client.ts";
import type { Database } from "./database.ts";
import { pathOf } from "./http.ts";
import { log } from "./log.ts";
import { findLogin, type Login } from "./storage/index.ts";

export const SOCKET_PATH = "/ws";

const LIMITS = {
  /** Enough for the largest command, a new turn order of 500 creatures. */
  maxMessageBytes: 64 * 1024,
  maxConnections: 100,
  /** So that one account cannot take the places of the others. */
  maxConnectionsPerUser: 20,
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

export interface Sockets {
  /**
   * Closes the sockets opened with these sessions (`Login.id`). From now on nothing that they send is
   * read, and nothing reaches them.
   */
  end: (loginIds: readonly string[]) => void;
  /** Closes them all, within `closeTimeoutMs`, and accepts no more. */
  closeAll: () => Promise<void>;
}

/** Accepts sockets on the server, only with a session. */
export function attachSocket(
  server: Server,
  options: {
    database: Database;
    readClient: ReadClient;
    allowedOrigins: readonly string[];
    limits?: Partial<SocketLimits>;
  },
): Sockets {
  const limits = { ...LIMITS, ...options.limits };
  // `closeTimeout` is missing from the types of `ws`.
  const socketOptions: ServerOptions & { closeTimeout: number } = {
    noServer: true,
    maxPayload: limits.maxMessageBytes,
    closeTimeout: limits.closeTimeoutMs,
  };
  const sockets = new WebSocketServer(socketOptions);
  const waitingForPong = new WeakSet<WebSocket>();
  const logins = new Map<WebSocket, Login>();
  let closing = false;

  const end = (socket: WebSocket) => {
    socket.removeAllListeners("message");
    socket.close(SESSION_ENDED);
  };

  server.on("upgrade", (request, stream, head) => {
    if (pathOf(request) !== SOCKET_PATH) return refuseUpgrade(stream, 404);
    if (closing) return refuseUpgrade(stream, 503);
    const { secure } = options.readClient(request);
    if (!isOriginAllowed(request, options.allowedOrigins, secure)) {
      log.warn("Socket refused: wrong origin. Behind a proxy, check LUCERNA_ALLOWED_ORIGINS");
      return refuseUpgrade(stream, 403);
    }
    let login: Login | undefined;
    try {
      const token = readSessionToken(request, secure);
      login = token === undefined ? undefined : findLogin(options.database, token);
    } catch (error) {
      log.error("Socket refused: the session cannot be read", { cause: String(error) });
      return refuseUpgrade(stream, 500);
    }
    if (!login) return refuseUpgrade(stream, 401);
    const userId = login.user.id;
    const own = [...logins.values()].filter(({ user }) => user.id === userId).length;
    if (own >= limits.maxConnectionsPerUser || sockets.clients.size >= limits.maxConnections) {
      log.warn("Socket refused: too many connections", { open: sockets.clients.size, own });
      return refuseUpgrade(stream, 503);
    }
    // All of this happens in one go, so the session cannot end before the socket is in the list.
    sockets.handleUpgrade(request, stream, head, (socket) => {
      logins.set(socket, login);
      socket.on("close", () => logins.delete(socket));
      socket.on("pong", () => waitingForPong.delete(socket));
      // `ws` closes the connection after an error, which is always a fault of the client.
      socket.on("error", () => {});
      talk(socket, limits);
    });
  });

  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [socket, { expiresAt }] of logins) {
      if (expiresAt <= now) end(socket);
      else if (waitingForPong.has(socket)) socket.terminate();
      else {
        waitingForPong.add(socket);
        socket.ping();
      }
    }
  }, limits.heartbeatMs);

  const closeAll = async () => {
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

  return {
    end(loginIds) {
      for (const [socket, { id }] of logins) if (loginIds.includes(id)) end(socket);
    },
    closeAll,
  };
}

/**
 * Commands are not run yet, so every client is treated as `players_screen`, the least of the roles.
 * That role can send no command: what follows the hello is refused without being read.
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

function refuseUpgrade(stream: Duplex, status: 401 | 403 | 404 | 500 | 503): void {
  stream.on("error", () => {});
  stream.once("finish", () => stream.destroy());
  stream.end(
    `HTTP/1.1 ${status} ${STATUS_CODES[status]}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
  );
}
