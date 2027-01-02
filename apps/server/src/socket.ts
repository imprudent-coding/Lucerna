import { STATUS_CODES, type IncomingMessage, type Server } from "node:http";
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
import type { CheckPlayersKey } from "./players-key.ts";
import { findLogin, isLogin, StorageError, type Login } from "./storage/index.ts";
import {
  INTERNAL_ERROR,
  TRY_AGAIN_LATER,
  type CommandOutcome,
  type GmSeat,
  type Screen,
  type Tables,
} from "./tables.ts";

/** For the GM, with the session. */
export const SOCKET_PATH = "/ws";
/** For the players' screen, with the key of its link. The session of the same browser does not count. */
export const PLAYERS_SOCKET_PATH = "/ws/players";

const LIMITS = {
  /** Enough for the largest command, such as 500 tokens to place or long notes in any alphabet. */
  maxMessageBytes: 256 * 1024,
  maxConnections: 100,
  /** So that one account cannot take the places of the others. */
  maxConnectionsPerUser: 20,
  /** Players' screens on the campaigns of one owner. */
  maxPlayersPerOwner: 20,
  /** Connections that have not shown a valid key. One more takes the place of the oldest. */
  maxStrangers: 20,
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
  /** How long commands wait for another program that is writing in the database. */
  busyTimeoutMs: 5_000,
};
export type SocketLimits = typeof LIMITS;

/** Standard close codes of WebSocket. `ws` sends 1009 by itself for a message that is too big. */
const GOING_AWAY = 1001;
const POLICY_VIOLATION = 1008;

/** Between two attempts of a command on a busy database. */
const BUSY_RETRY_MS = 50;
/** Work on the messages of one connection before the server does something else. */
const MAX_WORK_MS = 20;

export interface Sockets {
  /**
   * Closes the sockets opened with these sessions (`Login.id`). From now on nothing that they send is
   * read, and nothing reaches them.
   */
  end: (loginIds: readonly string[]) => void;
  /** Closes them all, within `closeTimeoutMs`, and accepts no more. */
  closeAll: () => Promise<void>;
}

/** Who is at the other end: a browser with a session, or one that must show a key. */
type Visitor = { login: Login } | { login?: never; address: string };

/** Accepts sockets on the server. */
export function attachSocket(
  server: Server,
  options: {
    database: Database;
    tables: Tables;
    readClient: ReadClient;
    allowedOrigins: readonly string[];
    checkPlayersKey: CheckPlayersKey;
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
  /** The oldest first. */
  const open = new Map<WebSocket, { visitor: Visitor; connection: Connection }>();
  const { tables, checkPlayersKey } = options;
  let closing = false;

  /** Another program can end a session too, such as the command that sets a new password. */
  const hasEnded = ({ login }: Visitor): boolean => {
    if (!login) return false;
    if (login.expiresAt <= Date.now()) return true;
    try {
      return !isLogin(options.database, login.id);
    } catch (error) {
      log.error("A session cannot be read", { cause: String(error) });
      return false;
    }
  };

  server.on("upgrade", (request, stream, head) => {
    const path = pathOf(request);
    if (path !== SOCKET_PATH && path !== PLAYERS_SOCKET_PATH) return refuseUpgrade(stream, 404);
    if (closing) return refuseUpgrade(stream, 503);
    const { secure, address } = options.readClient(request);
    if (!isOriginAllowed(request, options.allowedOrigins, secure)) {
      log.warn("Socket refused: wrong origin. Behind a proxy, check LUCERNA_ALLOWED_ORIGINS");
      return refuseUpgrade(stream, 403);
    }
    if (path === PLAYERS_SOCKET_PATH) return accept(request, stream, head, { address });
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
    const own = [...open.values()].filter(
      ({ visitor }) => visitor.login?.user.id === userId,
    ).length;
    if (own >= limits.maxConnectionsPerUser) {
      log.warn("Socket refused: too many connections of one user", { own });
      return refuseUpgrade(stream, 503);
    }
    accept(request, stream, head, { login });
  });

  /**
   * A players' screen shows its key at once, so the connection that has waited the longest is the one that
   * matters least: whoever opens many of them without a key loses them, and a screen still enters.
   */
  const makeRoom = (visitor: Visitor): boolean => {
    const strangers = [...open].filter(
      ([, entry]) => !entry.visitor.login && !entry.connection.playersOf(),
    );
    const isFull = open.size >= limits.maxConnections;
    if (!isFull && (visitor.login || strangers.length < limits.maxStrangers)) return true;
    const [oldest] = strangers;
    if (!oldest) return false;
    const [socket, { connection }] = oldest;
    connection.close(TRY_AGAIN_LATER);
    socket.terminate();
    open.delete(socket);
    return true;
  };

  const accept = (request: IncomingMessage, stream: Duplex, head: Buffer, visitor: Visitor) => {
    if (!makeRoom(visitor)) {
      log.warn("Socket refused: too many connections", { open: open.size });
      return refuseUpgrade(stream, 503);
    }
    const canOpenPlayers = (ownerId: string) =>
      [...open.values()].filter(({ connection }) => connection.playersOf() === ownerId).length <
      limits.maxPlayersPerOwner;
    // All of this happens in one go, so a session cannot end before the socket is in the list.
    sockets.handleUpgrade(request, stream, head, (socket) => {
      const connection = talk(socket, {
        visitor,
        hasEnded: () => hasEnded(visitor),
        limits,
        tables,
        checkPlayersKey,
        canOpenPlayers,
      });
      open.set(socket, { visitor, connection });
      socket.on("close", () => {
        open.delete(socket);
        waitingForPong.delete(socket);
      });
      socket.on("pong", () => waitingForPong.delete(socket));
      // `ws` closes the connection after an error, which is always a fault of the client.
      socket.on("error", () => {});
    });
  };

  const heartbeat = setInterval(() => {
    for (const [socket, { visitor, connection }] of open) {
      if (hasEnded(visitor)) connection.close(SESSION_ENDED);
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
      for (const { visitor, connection } of open.values()) {
        if (visitor.login && loginIds.includes(visitor.login.id)) connection.close(SESSION_ENDED);
      }
    },
    closeAll,
  };
}

interface Connection {
  /** Nothing is read, sent or done for it any more. */
  close: (code: number) => void;
  sayAlive: () => void;
  /** The owner of the campaign, if this is an open players' screen. */
  playersOf: () => string | undefined;
}

/** From the hello to the close of one connection. */
function talk(
  socket: WebSocket,
  { visitor, hasEnded, limits, tables, checkPlayersKey, canOpenPlayers }: TalkOptions,
): Connection {
  const queue: (() => unknown)[] = [];
  let isOver = false;
  let isWelcome = false;
  let playersOwner: string | undefined;
  let leaveTable = () => {};
  let largest = 0;
  let allowance = limits.messageBurst;
  let refilledAt = performance.now();
  let waiting: NodeJS.Timeout | undefined;
  /** Since when the database has been busy for the commands in the queue. */
  let busySince: number | undefined;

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
  const sendText = (text: string, done?: () => void) => {
    if (isOver) return;
    // One whole state can be larger than the limit, and takes time on a slow line.
    if (socket.bufferedAmount > limits.maxBufferedBytes + largest) {
      log.warn("Socket closed: it does not read what it receives");
      finish();
      return socket.terminate();
    }
    largest = Math.max(largest, Buffer.byteLength(text));
    socket.send(text, done);
  };
  /** The views for a players' screen whose line is still busy with the one before. */
  let views: string[] = [];
  let isSendingView = false;
  const flushViews = () => {
    const text = isSendingView ? undefined : views.shift();
    if (text === undefined) return;
    isSendingView = true;
    sendText(text, () => {
      isSendingView = false;
      flushViews();
    });
  };
  const sendView: Screen["send"] = (text, replaces = false) => {
    views = replaces ? [text] : [...views, text];
    flushViews();
  };
  const send = (message: GmServerMessage | PlayersServerMessage) =>
    sendText(JSON.stringify(message));
  const refuse = (error: PlayersError, code = POLICY_VIOLATION) => {
    send({ type: "error", error });
    close(code);
  };
  const screen: Screen = { send: (text) => sendText(text), close };

  const onHello = (input: unknown) => {
    const result = parseHello(input);
    if (!result.ok) return refuse(result.error as PlayersError);
    isWelcome = true;
    send({ type: "welcome", protocolVersion: PROTOCOL_VERSION });
    read = onOpening;
  };
  const onOpening = (input: unknown) => {
    const opening = parseOpening(input);
    const { login } = visitor;
    let open: (() => void) | undefined;
    if (login) {
      if (opening?.type === "open_table") open = () => openTable(login, opening.campaignId);
    } else if (opening?.type === "open_players_screen") {
      open = () => openPlayersScreen(visitor.address, opening.key);
    }
    if (!open) return refuse({ code: "hello_expected", params: {} });
    clearTimeout(timer);
    spend(limits.stateCost);
    try {
      open();
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      if (error.code === "not_found") return close(TABLE_CLOSED);
      log.error("A table cannot be opened", { cause: String(error) });
      refuse({ code: "internal_error", params: {} }, TABLE_CLOSED);
    }
  };
  const openTable = ({ user }: Login, campaignId: string) => {
    const { id: ownerId, role } = user;
    if (!canOpenTable(role)) return close(TABLE_CLOSED);
    const seat = tables.openForGm({ ownerId, campaignId }, screen);
    leaveTable = seat.leave;
    read = (input) => onGmMessage(seat, role, input);
  };
  const openPlayersScreen = (address: string, key: string) => {
    const { link, seconds } = checkPlayersKey(key, address);
    if (!link) return close(seconds > 0 ? TRY_AGAIN_LATER : TABLE_CLOSED);
    const { ref } = link;
    if (!canOpenPlayers(ref.ownerId)) {
      log.warn("Socket closed: too many players' screens of one owner");
      return close(TRY_AGAIN_LATER);
    }
    leaveTable = tables.openForPlayers(ref, { send: sendView, close });
    playersOwner = ref.ownerId;
    // That screen has no requests, so there is nothing to read in what it sends.
    read = () => send({ type: "error", error: { code: "forbidden", params: {} } });
  };
  const onGmMessage = (seat: GmSeat, role: Role, input: unknown): Done => {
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
    let outcome: CommandOutcome | "busy" = canSend(role, type)
      ? seat.run(parsed.command)
      : { ok: false, error: { code: "forbidden", params: {} } };
    if (outcome === "busy") {
      busySince ??= performance.now();
      if (performance.now() - busySince < limits.busyTimeoutMs) return "again";
      // Those behind it fail at once, if it is still busy: they have waited as long.
      log.error("A command failed: the database is busy", { command: type });
      outcome = { ok: false, error: { code: "internal_error", params: {} } };
    } else busySince = undefined;
    if (outcome.ok) send({ type: "accepted", requestId, createdIds: [...outcome.createdIds] });
    else send({ type: "rejected", requestId, error: outcome.error });
  };

  /** What to do with the next message. */
  let read: (input: unknown) => Done = onHello;

  const spend = (cost: number) => (allowance -= cost);
  /**
   * Who sends too much is read more slowly: no command is lost or refused. What had already arrived
   * waits in the queue, at most one piece of what the network delivers.
   */
  const work = () => {
    waiting = undefined;
    const startedAt = performance.now();
    const workAgain = (delayMs: number) => {
      socket.pause();
      waiting = setTimeout(work, delayMs);
    };
    for (;;) {
      const now = performance.now();
      const earned = ((now - refilledAt) * limits.messagesPerSecond) / 1000;
      allowance = Math.min(limits.messageBurst, allowance + earned);
      refilledAt = now;
      const [next] = queue;
      if (!next) {
        busySince = undefined;
        return socket.resume();
      }
      if (allowance < 1) {
        return workAgain(((1 - allowance) * 1000) / limits.messagesPerSecond + 1);
      }
      if (now - startedAt > MAX_WORK_MS) return workAgain(0);
      if (hasEnded()) return close(SESSION_ENDED);
      try {
        if (read(next()) === "again") return workAgain(BUSY_RETRY_MS);
        queue.shift();
        spend(1);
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
    playersOf: () => playersOwner,
  };
}

/** `again` if the message could not be done now, and must be read again later. */
type Done = "again" | void;

interface TalkOptions {
  visitor: Visitor;
  /** Its session has ended. */
  hasEnded: () => boolean;
  limits: SocketLimits;
  tables: Tables;
  checkPlayersKey: CheckPlayersKey;
  /** There is still room for a players' screen of this owner. */
  canOpenPlayers: (ownerId: string) => boolean;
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
