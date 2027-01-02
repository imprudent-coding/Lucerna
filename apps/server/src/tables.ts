import { randomUUID } from "node:crypto";
import {
  TABLE_CLOSED,
  type Changes,
  type Command,
  type GmServerMessage,
  type PlayersServerMessage,
  type PlayersView,
  type ProtocolError,
  type TableState,
} from "@lucerna/schema";
import { applyChanges, applyCommand, playersView, Sight } from "@lucerna/table";
import { isBusy, isDiskFull, withoutWaiting, type Database } from "./database.ts";
import { log } from "./log.ts";
import {
  findImage,
  loadTableState,
  readLastSteps,
  saveChanges,
  StorageError,
  type CampaignRef,
  type SavedChanges,
} from "./storage/index.ts";

/** Standard close code of WebSocket: the client tries again later. */
export const INTERNAL_ERROR = 1011;
/** The same, when nothing is broken. */
export const TRY_AGAIN_LATER = 1013;
const PROBLEM: ProtocolError = { code: "internal_error", params: {} };
const DISK_FULL: ProtocolError = { code: "disk_full", params: {} };

/** One connection, as the table sees it. */
export interface Screen {
  /**
   * `replaces` is for a view that makes those before it useless: on a slow line, the ones still waiting are
   * not sent.
   */
  send: (text: string, replaces?: boolean) => void;
  /** After this, the screen is no longer at the table. */
  close: (code: number) => void;
}

export type CommandOutcome =
  { ok: true; createdIds: readonly string[] } | { ok: false; error: ProtocolError };

export interface GmSeat {
  /** With `busy`, another program is writing in the database: nothing was done, try again later. */
  run: (command: Command) => CommandOutcome | "busy";
  /** Sends the whole state again, to this screen only. */
  sendState: () => void;
  leave: () => void;
}

/** A view, and the message it is in. */
interface Sent {
  readonly view: PlayersView;
  readonly text: string;
}

interface Table {
  readonly ref: CampaignRef;
  revision: number;
  state: TableState;
  readonly gms: Set<Screen>;
  readonly players: Set<Screen>;
  readonly sight: Sight;
  /** The last view sent to the players. */
  shown?: Sent;
  /** While the screen is frozen: what it goes on showing. It is never made from the state of now. */
  kept?: Sent;
}

const toText = (message: GmServerMessage | PlayersServerMessage) => JSON.stringify(message);

/**
 * The campaigns open on some screen, in memory. Each function does all its work before returning, so
 * what happens to one table has an order: no command starts before the one before it is saved and
 * sent. A table is loaded for its first screen and forgotten with the last one.
 */
export class Tables {
  readonly #database: Database;
  readonly #running = new Map<string, Table>();

  constructor(database: Database) {
    this.#database = database;
  }

  /** Sends the state, then every change. Fails like `loadTableState`. */
  openForGm(ref: CampaignRef, screen: Screen): GmSeat {
    const table = this.#open(ref);
    table.gms.add(screen);
    screen.send(stateOf(table));
    return {
      run: (command) => this.#run(table, command),
      sendState: () => screen.send(stateOf(table)),
      leave: () => this.#leave(table, screen),
    };
  }

  /**
   * For the players' screen: it receives views and nothing else. The caller has checked that it can see
   * this campaign. Returns what removes it. Fails like `loadTableState`.
   */
  openForPlayers(ref: CampaignRef, screen: Screen): () => void {
    const table = this.#open(ref);
    table.players.add(screen);
    try {
      table.shown ??= makeView(table);
      if (table.kept) screen.send(table.kept.text);
      screen.send(table.shown.text, replacesOthers(table.shown));
    } catch (error) {
      this.#leave(table, screen);
      throw error;
    }
    return () => this.#leave(table, screen);
  }

  /** To call after changing these campaigns without a command. */
  reload(campaignIds: readonly string[]): void {
    for (const id of campaignIds) {
      const table = this.#running.get(id);
      if (table) this.#reload(table);
    }
  }

  /** To call after deleting a campaign. */
  close(campaignId: string): void {
    const table = this.#running.get(campaignId);
    if (table) this.#close(table, TABLE_CLOSED);
  }

  /** To call after the link of the players' screen was revoked or replaced. */
  closePlayers(campaignId: string, code = TABLE_CLOSED): void {
    for (const screen of [...(this.#running.get(campaignId)?.players ?? [])]) {
      screen.close(code);
    }
  }

  /** To call when this user no longer runs campaigns. The screens try again, as this can change back. */
  closePlayersOf(ownerId: string): void {
    for (const { ref } of [...this.#running.values()]) {
      if (ref.ownerId === ownerId) this.closePlayers(ref.campaignId, TRY_AGAIN_LATER);
    }
  }

  /**
   * What the players' screens of this campaign show now, or nothing if none is open. While they are frozen it is
   * the view before.
   */
  viewOfPlayers(campaignId: string): PlayersView | undefined {
    const table = this.#running.get(campaignId);
    return table && table.players.size > 0 ? (table.kept ?? table.shown)?.view : undefined;
  }

  #open(ref: CampaignRef): Table {
    const running = this.#running.get(ref.campaignId);
    if (running) {
      if (running.ref.ownerId === ref.ownerId) return running;
      throw new StorageError("not_found", `Campaign ${ref.campaignId} does not exist`);
    }
    const loaded = loadTableState(this.#database, ref);
    const table: Table = { ref, ...loaded, gms: new Set(), players: new Set(), sight: new Sight() }; // prettier-ignore
    this.#running.set(ref.campaignId, table);
    return table;
  }

  #leave(table: Table, screen: Screen): void {
    table.gms.delete(screen);
    table.players.delete(screen);
    if (table.gms.size + table.players.size > 0) return;
    // After a deletion, another table could be there with the same id.
    if (this.#running.get(table.ref.campaignId) === table) {
      this.#running.delete(table.ref.campaignId);
    }
  }

  #run(table: Table, command: Command): CommandOutcome | "busy" {
    const { ref, state, revision, sight } = table;
    let otherIds: string[];
    let createdIds: string[];
    let changes: Changes;
    try {
      const result = applyCommand(state, command, {
        newId: randomUUID,
        findImage: (id) => findImage(this.#database, ref, id),
        sight,
        history: { revision, readLast: (count) => readLastSteps(this.#database, ref, count) },
      });
      if (!result.ok) return result;
      if (result.state === state) return { ok: true, createdIds: [] };
      const saved = withoutWaiting(this.#database, () =>
        saveChanges(this.#database, ref, revision, result.changes, result.history),
      );
      // From what was stored, so that the memory cannot differ from it.
      const { lastStep } = result.changes;
      changes = { ...toChanges(saved.changes), ...(lastStep !== undefined && { lastStep }) };
      table.state = applyChanges(state, changes);
      table.revision = saved.revision;
      createdIds = result.createdIds;
      otherIds = saved.otherCampaigns.map(({ campaignId }) => campaignId);
    } catch (error) {
      if (isBusy(error)) return "busy";
      log.error("A command failed", { command: command.type, cause: String(error) });
      // It is not always known if a disk that fails has saved or not.
      this.#reload(table);
      return { ok: false, error: isDiskFull(error) ? DISK_FULL : PROBLEM };
    }
    const text = toText({ type: "changes", revision: table.revision, changes });
    for (const screen of [...table.gms]) screen.send(text);
    this.#sendView(table, state);
    this.reload(otherIds);
    return { ok: true, createdIds };
  }

  /** Reads the table again. The screens receive it only if it is not what they have. */
  #reload(table: Table): void {
    const { revision: before, state } = table;
    try {
      Object.assign(table, loadTableState(this.#database, table.ref));
    } catch (error) {
      const isGone = error instanceof StorageError && error.code === "not_found";
      if (!isGone) log.error("A table was closed: it cannot be read", { cause: String(error) });
      return this.#close(table, isGone ? TABLE_CLOSED : INTERNAL_ERROR);
    }
    if (table.revision === before) return;
    const text = stateOf(table);
    for (const screen of [...table.gms]) screen.send(text);
    this.#sendView(table, state);
  }

  /**
   * Only if the players would see something new: even an identical message would tell them that
   * something happened. `before` is the state that they were seeing.
   */
  #sendView(table: Table, before: TableState): void {
    try {
      this.#keepView(table, before);
      if (table.players.size === 0) {
        delete table.shown;
        return;
      }
      const next = makeView(table);
      if (next.text === table.shown?.text) return;
      table.shown = next;
      for (const screen of [...table.players]) screen.send(next.text, replacesOthers(next));
    } catch (error) {
      // The command is already saved. The players' screen comes back by itself.
      log.error("The view of the players failed", { cause: String(error) });
      delete table.shown;
      for (const screen of [...table.players]) screen.close(INTERNAL_ERROR);
    }
  }

  /** Also without a players' screen: one that opens later shows the moment when it was frozen. */
  #keepView(table: Table, before: TableState): void {
    if (!isFrozen(table.state)) delete table.kept;
    else if (!isFrozen(before)) table.kept = table.shown ?? makeView({ ...table, state: before });
  }

  #close(table: Table, code: number): void {
    this.#running.delete(table.ref.campaignId);
    for (const screen of [...table.gms, ...table.players]) screen.close(code);
  }
}

/** Under the curtain the players see the curtain, whatever the mode. */
const isFrozen = ({ session }: TableState) =>
  session.visionMode === "frozen" && !session.curtain.lowered;

/** A frozen screen goes on showing the view before, so it must receive that one too. */
const replacesOthers = ({ view }: Sent) => view.stage !== "frozen";

function makeView({ state, sight }: Table): Sent {
  const view = playersView(state, sight);
  return { view, text: toText({ type: "view", view }) };
}

const stateOf = ({ revision, state }: Table) => toText({ type: "state", revision, state });

function toChanges({ campaign, session, deleted, ...lists }: SavedChanges): Changes {
  const withoutEmpty = (all: object) =>
    Object.fromEntries(Object.entries(all).filter(([, list]: [string, unknown[]]) => list.length));
  const gone = withoutEmpty(deleted);
  return {
    ...(campaign && { campaign }),
    ...(session && { session }),
    ...withoutEmpty(lists),
    ...(Object.keys(gone).length > 0 && { deleted: gone }),
  };
}
