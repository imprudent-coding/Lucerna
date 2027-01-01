import {
  ALIVE_EVERY_MS,
  PROTOCOL_VERSION,
  SESSION_ENDED,
  TABLE_CLOSED,
  type GmServerMessage,
  type PlayersServerMessage,
  type PlayersView,
  type TableOpening,
  type TableState,
} from "@lucerna/schema";
import { applyChanges } from "@lucerna/table";
import type { BackendError, CommandInput, GmTable, Table, TableSnapshot } from "./backend.ts";

const FIRST_DELAY_MS = 500;
const MAX_DELAY_MS = 15_000;
/** The server says something at least every `ALIVE_EVERY_MS`: after this, the connection is lost. */
const SILENCE_MS = 2.5 * ALIVE_EVERY_MS;
/** How long a table stays connected without listeners, as when a component is mounted again. */
const RELEASE_MS = 500;

const LOST: BackendError = { code: "connection_lost", params: {} };

/** What a connection needs from outside. */
export interface ConnectionOptions {
  createSocket: () => WebSocket;
  /**
   * Whether the server would let this screen in. A browser does not tell the page why a socket was refused,
   * so this is the way to know.
   */
  check: () => Promise<Check>;
  onSessionEnd?: () => void;
}

/** An error is final. Without an answer, the connection tries again. */
export type Check = "ready" | "no_answer" | BackendError;

type ServerMessage = GmServerMessage | PlayersServerMessage;

/** The connection of one table, with its recovery. See docs/decisions/0018. */
abstract class TableConnection<Content> implements Omit<Table<Content>, "imageSource"> {
  #snapshot: TableSnapshot<Content> = { connection: "connecting", content: null, error: null };
  readonly #listeners = new Set<() => void>();
  readonly #opening: TableOpening;
  /** The reason to give when the server closes the table without another one. */
  readonly #closedError: BackendError;
  readonly #options: ConnectionOptions;

  #socket: WebSocket | null = null;
  /** Changes whenever what was going on is replaced, so that what ends late is ignored. */
  #turn = 0;
  #isRunning = false;
  #failures = 0;
  #mustCheck: boolean;
  #heardAt = 0;
  #serverError: BackendError | null = null;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #silenceTimer: ReturnType<typeof setTimeout> | undefined;
  #releaseTimer: ReturnType<typeof setTimeout> | undefined;

  /** `checksFirst` is for a screen whose check also prepares something. */
  constructor(
    opening: TableOpening,
    closedError: BackendError,
    options: ConnectionOptions,
    checksFirst = false,
  ) {
    this.#mustCheck = checksFirst;
    this.#opening = opening;
    this.#closedError = closedError;
    this.#options = options;
  }

  readonly getSnapshot = () => this.#snapshot;

  readonly subscribe = (listener: () => void) => {
    // So that the same function can be given twice.
    const entry = () => listener();
    this.#listeners.add(entry);
    clearTimeout(this.#releaseTimer);
    if (!this.#isRunning && this.#snapshot.connection !== "closed") this.#start();
    return () => {
      if (!this.#listeners.delete(entry) || this.#listeners.size > 0) return;
      this.#releaseTimer = setTimeout(() => this.#release(), RELEASE_MS);
    };
  };

  /** Any message with the content, or about it. */
  protected abstract receive(message: ServerMessage): void;
  /** No answer can arrive any more on the connection that there was. */
  protected abstract forgetRequests(): void;

  protected show(content: Content): void {
    this.#failures = 0;
    this.#publish({ connection: "connected", content, error: null });
  }

  protected send(message: object): void {
    this.#socket?.send(JSON.stringify(message));
  }

  #start(): void {
    this.#isRunning = true;
    window.addEventListener("online", this.#onOnline);
    document.addEventListener("visibilitychange", this.#onVisibilityChange);
    void this.#connect();
  }

  /** Leaves nothing running. */
  #stop(): void {
    this.#isRunning = false;
    window.removeEventListener("online", this.#onOnline);
    document.removeEventListener("visibilitychange", this.#onVisibilityChange);
    this.#drop();
  }

  #release(): void {
    if (!this.#isRunning) return;
    this.#stop();
    this.#failures = 0;
    this.#snapshot = { ...this.#snapshot, connection: "connecting" };
  }

  /** For good, with a reason. */
  #finish(error: BackendError): void {
    this.#stop();
    this.#publish({ connection: "closed", content: null, error });
  }

  #drop(): void {
    this.#turn++;
    clearTimeout(this.#retryTimer);
    clearTimeout(this.#silenceTimer);
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
    this.forgetRequests();
  }

  async #connect(): Promise<void> {
    this.#drop();
    const turn = this.#turn;
    const { check, createSocket, onSessionEnd } = this.#options;
    if (this.#mustCheck) {
      const answer = await check();
      if (turn !== this.#turn) return;
      if (answer === "no_answer") return this.#retryLater();
      if (answer !== "ready") {
        this.#finish(answer);
        if (answer.code === "not_signed_in") onSessionEnd?.();
        return;
      }
    }
    this.#serverError = null;
    // Until it opens: the server could be refusing it.
    this.#mustCheck = true;
    const socket = createSocket();
    this.#socket = socket;
    this.#expectMessage();
    socket.addEventListener("open", () => {
      if (turn !== this.#turn) return;
      this.#mustCheck = false;
      this.send({ type: "hello", protocolVersion: PROTOCOL_VERSION });
      this.send(this.#opening);
    });
    socket.addEventListener("message", ({ data }: MessageEvent<string>) => {
      if (turn !== this.#turn) return;
      this.#expectMessage();
      // Not checked: the server has the same version, and sends what its schemas accept.
      this.#onMessage(JSON.parse(data) as ServerMessage);
    });
    socket.addEventListener("close", ({ code }) => {
      if (turn === this.#turn) this.#onClose(code);
    });
  }

  #onMessage(message: ServerMessage): void {
    if (message.type !== "error") return this.receive(message);
    const { error } = message;
    // Trying again would give the same answer: only loading the page again helps.
    if (error.code === "unsupported_protocol_version") return this.#finish(error);
    if (error.code === "internal_error") this.#serverError = error;
  }

  #onClose(code: number): void {
    if (code === TABLE_CLOSED) return this.#finish(this.#serverError ?? this.#closedError);
    // The login may be a new one, as after changing the password.
    if (code === SESSION_ENDED) this.#mustCheck = true;
    this.#retryLater();
  }

  /** After a delay that grows, and is random so that the screens do not all come back together. */
  #retryLater(): void {
    this.#drop();
    const longest = Math.min(MAX_DELAY_MS, FIRST_DELAY_MS * 2 ** this.#failures);
    this.#failures++;
    this.#retryTimer = setTimeout(() => void this.#connect(), longest * (0.5 + Math.random() / 2));
    this.#showReconnecting();
  }

  #showReconnecting(): void {
    if (this.#snapshot.connection !== "connected") return;
    this.#publish({ ...this.#snapshot, connection: "reconnecting" });
  }

  #expectMessage(): void {
    this.#heardAt = Date.now();
    clearTimeout(this.#silenceTimer);
    this.#silenceTimer = setTimeout(() => this.#retryLater(), SILENCE_MS);
  }

  /** The old connection, if there is one, belongs to a network that went away. */
  readonly #onOnline = () => {
    this.#failures = 0;
    void this.#connect();
    this.#showReconnecting();
  };

  /** A hidden page and a sleeping computer do not run the timers on time. */
  readonly #onVisibilityChange = () => {
    if (document.visibilityState !== "visible") return;
    if (this.#socket && Date.now() - this.#heardAt < SILENCE_MS) return;
    this.#onOnline();
  };

  #publish(snapshot: TableSnapshot<Content>): void {
    this.#snapshot = snapshot;
    for (const listener of [...this.#listeners]) listener();
  }
}

type Answer = Awaited<ReturnType<GmTable["send"]>>;

export class GmConnection extends TableConnection<TableState> {
  #revision = 0;
  /** A change is missing: what follows waits for the whole state. */
  #isBehind = false;
  #lastRequest = 0;
  readonly #requests = new Map<string, (answer: Answer) => void>();
  /** Accepted, with a change that is not in the content yet. */
  #accepted: { resolve: (answer: Answer) => void; answer: Answer }[] = [];

  constructor(campaignId: string, options: ConnectionOptions) {
    const error: BackendError = { code: "not_found", params: { of: "campaign", id: campaignId } };
    super({ type: "open_table", campaignId }, error, options);
  }

  /**
   * A command is sent once: if its answer is lost, the state received after the reconnection tells
   * whether it was done, and nothing is repeated by itself.
   */
  readonly run = (command: CommandInput): Promise<Answer> => {
    if (this.getSnapshot().connection !== "connected") {
      return Promise.resolve({ ok: false, error: LOST });
    }
    // Only the answers of this connection carry it.
    const requestId = `r${++this.#lastRequest}`;
    return new Promise((resolve) => {
      this.#requests.set(requestId, resolve);
      this.send({ ...command, requestId });
    });
  };

  protected override receive(message: ServerMessage): void {
    switch (message.type) {
      case "state":
        this.#revision = message.revision;
        this.#isBehind = false;
        this.show(message.state);
        for (const { resolve, answer } of this.#accepted.splice(0)) resolve(answer);
        return;
      case "changes": {
        const { content } = this.getSnapshot();
        if (this.#isBehind || !content) return;
        if (message.revision !== this.#revision + 1) {
          this.#isBehind = true;
          return this.send({ type: "get_state" });
        }
        this.#revision = message.revision;
        return this.show(applyChanges(content, message.changes));
      }
      case "accepted": {
        const resolve = this.#take(message.requestId);
        const answer: Answer = { ok: true, value: { createdIds: message.createdIds } };
        if (!resolve) return;
        if (this.#isBehind) this.#accepted.push({ resolve, answer });
        else resolve(answer);
        return;
      }
      case "rejected":
        return this.#take(message.requestId)?.({ ok: false, error: message.error });
    }
  }

  protected override forgetRequests(): void {
    this.#isBehind = false;
    const waiting = [...this.#requests.values(), ...this.#accepted.map(({ resolve }) => resolve)];
    this.#requests.clear();
    this.#accepted = [];
    for (const resolve of waiting) resolve({ ok: false, error: LOST });
  }

  #take(requestId: string): ((answer: Answer) => void) | undefined {
    const resolve = this.#requests.get(requestId);
    this.#requests.delete(requestId);
    return resolve;
  }
}

/** It receives whole views and asks nothing. */
export class PlayersConnection extends TableConnection<PlayersView> {
  constructor(key: string, options: ConnectionOptions) {
    super(
      { type: "open_players_screen", key },
      { code: "link_not_valid", params: {} },
      options,
      true,
    );
  }

  protected override receive(message: ServerMessage): void {
    if (message.type === "view") this.show(message.view);
  }

  protected override forgetRequests(): void {}
}
