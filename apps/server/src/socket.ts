import { STATUS_CODES, type Server } from "node:http";
import type { Duplex } from "node:stream";
import {
  ALIVE_EVERY_MS,
  canOpenTable,
  canSend,
  parseCommand,
  parseHello,
  parseOpening,
  PROTOCOL_VERSION,
  SESSION_ENDED,
  stateRequestSchema,
  TABLE_CLOSED,
  type GmServerMessage,
  type PlayersServerMessage,
  type Role,
} from "@lucerna/schema";
import { WebSocketServer, type RawData, type ServerOptions, type WebSocket } from "ws";
import { readSessionToken } from "./api/cookies.ts";
import { isOriginAllowed, type ReadClient } from "./client.ts";
import type { Database } from "./database.ts";
import { pathOf } from "./http.ts";
import { log } from "./log.ts";
import { findLogin, StorageError, type CampaignRef, type Login } from "./storage/index.ts";
import {
  INTERNAL_ERROR,
  type CommandOutcome,
  type GmSeat,
  type Screen,
  type Tables,
} from "./tables.ts";

export const SOCKET_PATH = "/ws";

const LIMITS = {
  /** Enough for the largest command, such as 500 tokens to place or long notes in any alphabet. */
  maxMessageBytes: 256 * 1024,
  maxConnections: 100,
  /** So that one account cannot take the places of the others. */
  maxConnectionsPerUser: 20,
  /** For the hello and the opening together. */
  helloTimeoutMs: 5_000,
  /** A connection that does not answer a ping before the next one is dropped. */
  heartbeatMs: ALIVE_EVERY_MS,
  /** Messages waiting for a client that does not read them, besides its largest one. */
  maxBufferedBytes: 1024 * 1024,
  /** Messages read at once, and then in a second. A GM who keeps a key pressed sends about 30. */
  messageBurst: 100,
  messagesPerSecond: 50,
  /** A whole state counts as this many messages more. */
  stateCost: 20,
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

/** The campaign that a key of the players' screen opens, or nothing if it opens none. */
export type FindPlayersCampaign = (key: string) => CampaignRef | undefined;

/** Accepts sockets on the server, only with a session. */
export function attachSocket(
  server: Server,
  options: {
    database: Database;
    tables: Tables;
    readClient: ReadClient;
    allowedOrigins: readonly string[];
    /** Without it, no key is valid. */
    findPlayersCampaign?: FindPlayersCampaign;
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
  /** How much was still to be sent at the last ping, for those that have not answered it. */
  const waitingForPong = new Map<WebSocket, number>();
  const open = new Map<WebSocket, { login: Login; connection: Connection }>();
  const { tables, findPlayersCampaign = () => undefined } = options;
  let closing = false;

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
    const own = [...open.values()].filter(({ login }) => login.user.id === userId).length;
    if (own >= limits.maxConnectionsPerUser || sockets.clients.size >= limits.maxConnections) {
      log.warn("Socket refused: too many connections", { open: sockets.clients.size, own });
      return refuseUpgrade(stream, 503);
    }
    // All of this happens in one go, so the session cannot end before the socket is in the list.
    sockets.handleUpgrade(request, stream, head, (socket) => {
      const connection = talk(socket, { login, limits, tables, findPlayersCampaign });
      open.set(socket, { login, connection });
      socket.on("close", () => {
        open.delete(socket);
        waitingForPong.delete(socket);
      });
      socket.on("pong", () => waitingForPong.delete(socket));
      // `ws` closes the connection after an error, which is always a fault of the client.
      socket.on("error", () => {});
    });
  });

  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [socket, { login, connection }] of open) {
      if (login.expiresAt <= now) connection.close(SESSION_ENDED);
      // On a slow line the ping can be waiting behind a large state.
      else if (socket.bufferedAmount >= (waitingForPong.get(socket) ?? Infinity)) {
        socket.terminate();
      } else {
        waitingForPong.set(socket, socket.bufferedAmount);
        socket.ping();
        // Browsers do not show the pings to the page.
        connection.sayAlive();
      }
    }
  }, limits.heartbeatMs);

  const closeAll = async () => {
    closing = true;
    clearInterval(heartbeat);
    const clients = [...open.keys()];
    const closed = clients.map((socket) => new Promise((resolve) => socket.once("close", resolve)));
    for (const { connection } of open.values()) connection.close(GOING_AWAY);
    const timer = setTimeout(() => {
      for (const socket of clients) socket.terminate();
    }, limits.closeTimeoutMs);
    await Promise.all(closed);
    clearTimeout(timer);
  };

  return {
    end(loginIds) {
      for (const { login, connection } of open.values()) {
        if (loginIds.includes(login.id)) connection.close(SESSION_ENDED);
      }
    },
    closeAll,
  };
}

interface Connection {
  /** Nothing is read, sent or done for it any more. */
  close: (code: number) => void;
  sayAlive: () => void;
}

/** From the hello to the close of one connection. */
function talk(
  socket: WebSocket,
  { login, limits, tables, findPlayersCampaign }: TalkOptions,
): Connection {
  const queue: (() => unknown)[] = [];
  let isOver = false;
  let isWelcome = false;
  let leaveTable = () => {};
  let largest = 0;
  let allowance = limits.messageBurst;
  let refilledAt = performance.now();
  let waiting: NodeJS.Timeout | undefined;

  const finish = () => {
    if (isOver) return;
    isOver = true;
    clearTimeout(timer);
    clearTimeout(waiting);
    queue.length = 0;
    socket.removeAllListeners("message");
    // To read the answer to the close.
    socket.resume();
    leaveTable();
  };
  const close = (code: number) => {
    finish();
    socket.close(code);
  };
  const sendText = (text: string) => {
    if (isOver) return;
    // One whole state can be larger than the limit, and takes time on a slow line.
    if (socket.bufferedAmount > limits.maxBufferedBytes + largest) {
      log.warn("Socket closed: it does not read what it receives");
      finish();
      return socket.terminate();
    }
    largest = Math.max(largest, Buffer.byteLength(text));
    socket.send(text);
  };
  const send = (message: GmServerMessage | PlayersServerMessage) =>
    sendText(JSON.stringify(message));
  const refuse = (error: PlayersError, code = POLICY_VIOLATION) => {
    send({ type: "error", error });
    close(code);
  };
  const screen: Screen = { send: sendText, close };

  const onHello = (input: unknown) => {
    const result = parseHello(input);
    if (!result.ok) return refuse(result.error as PlayersError);
    isWelcome = true;
    send({ type: "welcome", protocolVersion: PROTOCOL_VERSION });
    read = onOpening;
  };
  const onOpening = (input: unknown) => {
    const opening = parseOpening(input);
    if (!opening) return refuse({ code: "hello_expected", params: {} });
    clearTimeout(timer);
    spend(limits.stateCost);
    try {
      if (opening.type === "open_table") openTable(opening.campaignId);
      else openPlayersScreen(opening.key);
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      if (error.code === "not_found") return close(TABLE_CLOSED);
      log.error("A table cannot be opened", { cause: String(error) });
      refuse({ code: "internal_error", params: {} }, TABLE_CLOSED);
    }
  };
  const openTable = (campaignId: string) => {
    const { id: ownerId, role } = login.user;
    if (!canOpenTable(role)) return close(TABLE_CLOSED);
    const seat = tables.openForGm({ ownerId, campaignId }, screen);
    leaveTable = seat.leave;
    read = (input) => onGmMessage(seat, role, input);
  };
  const openPlayersScreen = (key: string) => {
    const ref = findPlayersCampaign(key);
    if (!ref) return close(TABLE_CLOSED);
    leaveTable = tables.openForPlayers(ref, screen);
    // That screen has no requests, so there is nothing to read in what it sends.
    read = () => send({ type: "error", error: { code: "forbidden", params: {} } });
  };
  const onGmMessage = (seat: GmSeat, role: Role, input: unknown) => {
    if (stateRequestSchema.safeParse(input).success) {
      spend(limits.stateCost);
      return seat.sendState();
    }
    const parsed = parseCommand(input);
    if (!parsed.ok) {
      const { requestId, error } = parsed;
      if (requestId === undefined) return send({ type: "error", error });
      return send({ type: "rejected", requestId, error });
    }
    const { requestId, type } = parsed.command;
    const outcome: CommandOutcome = canSend(role, type)
      ? seat.run(parsed.command)
      : { ok: false, error: { code: "forbidden", params: {} } };
    if (outcome.ok) send({ type: "accepted", requestId, createdIds: [...outcome.createdIds] });
    else send({ type: "rejected", requestId, error: outcome.error });
  };

  /** What to do with the next message. */
  let read: (input: unknown) => void = onHello;

  const spend = (cost: number) => (allowance -= cost);
  /**
   * Who sends too much is read more slowly: no command is lost or refused. What had already arrived
   * waits in the queue, at most one piece of what the network delivers.
   */
  const work = () => {
    waiting = undefined;
    for (;;) {
      const now = performance.now();
      const earned = ((now - refilledAt) * limits.messagesPerSecond) / 1000;
      allowance = Math.min(limits.messageBurst, allowance + earned);
      refilledAt = now;
      if (queue.length === 0) return socket.resume();
      if (allowance < 1) {
        socket.pause();
        waiting = setTimeout(work, ((1 - allowance) * 1000) / limits.messagesPerSecond + 1);
        return;
      }
      spend(1);
      const next = queue.shift();
      if (login.expiresAt <= Date.now()) return close(SESSION_ENDED);
      try {
        read(next?.());
      } catch (error) {
        log.error("A message failed", { cause: String(error) });
        refuse({ code: "internal_error", params: {} }, INTERNAL_ERROR);
      }
      if (isOver) return;
    }
  };

  const timer = setTimeout(() => {
    refuse({ code: "hello_expected", params: {} });
    // Without waiting for an answer: a silent client must not keep its place.
    socket.terminate();
  }, limits.helloTimeoutMs);
  socket.on("close", finish);
  socket.on("message", (data, isBinary) => {
    queue.push(() => (isBinary ? undefined : parseJson(data)));
    if (!waiting) work();
  });

  return {
    close,
    sayAlive: () => {
      if (isWelcome) send({ type: "alive" });
    },
  };
}

interface TalkOptions {
  login: Login;
  limits: SocketLimits;
  tables: Tables;
  findPlayersCampaign: FindPlayersCampaign;
}

type PlayersError = Extract<PlayersServerMessage, { type: "error" }>["error"];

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
