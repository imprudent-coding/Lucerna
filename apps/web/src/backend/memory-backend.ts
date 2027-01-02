import {
  MAX_UNDO_LENGTH,
  MAX_UNDO_STEPS,
  campaignSchema,
  canSend,
  changeCampaignRequestSchema,
  changeOwnAccountRequestSchema,
  changeOwnPasswordRequestSchema,
  changeUserRequestSchema,
  createCampaignRequestSchema,
  createUserRequestSchema,
  loginRequestSchema,
  parseCommand,
  parseEntity,
  sessionSchema,
  setPasswordRequestSchema,
  setupRequestSchema,
  toPublicUser,
  type CampaignSummary,
  type CreateUserRequest,
  type Language,
  type ImageSize,
  type PlayersView,
  type PublicUser,
  type TableState,
  type Tip,
  type UndoStep,
} from "@lucerna/schema";
import {
  applyCommand,
  playersFileIds,
  playersView,
  Sight,
  type HistoryChange,
} from "@lucerna/table";
import { defaultDistanceUnit } from "../i18n/format.ts";
import type {
  Backend,
  BackendError,
  CommandInput,
  GmTable,
  PlayersTable,
  Requests,
  Result,
  Table,
  TableSnapshot,
} from "./backend.ts";

/** The password is in clear: nothing here is a real account. */
export type MemoryUser = PublicUser & { password: string };

export interface MemoryHistory {
  /** Of the campaign. It only grows, because a step has it as its id. */
  revision: number;
  /** From the oldest. */
  steps: readonly UndoStep[];
}

export interface MemoryData {
  /** Without one, the administrator cannot be created. */
  setupCode?: string;
  users: MemoryUser[];
  tables: TableState[];
  /** What `undo` can take back in each campaign. Empty at the start. */
  histories?: Map<string, MemoryHistory>;
  images: Map<string, ImageSize & { source: Blob }>;
  /** Campaign of each key of a players' screen. */
  playersKeys: Map<string, string>;
  /** Who is already logged in. */
  currentUserId?: string;
}

export interface MemoryBackend extends Backend {
  /** Simulates a lost connection, for the tables and for the requests. */
  setOnline(isOnline: boolean): void;
  /** Simulates a login that expires. */
  endSession(): void;
  /** Tells the tables that someone else changed the data. */
  refresh(): void;
}

const fail = (error: BackendError): { ok: false; error: BackendError } => ({ ok: false, error });
const succeed = <Value>(value: Value): Result<Value> => ({ ok: true, value });
/** As the server does, with the errors of the fields. */
function validate<Entity extends object>(
  schema: Parameters<typeof parseEntity<Entity>>[0],
  input: unknown,
): Result<Entity> {
  const result = parseEntity(schema, input);
  if (result.ok) return succeed(result.entity);
  const { errors, truncated } = result;
  return fail({ code: "invalid_message", params: { errors, truncated } });
}

const LOST: BackendError = { code: "connection_lost", params: {} };
const NO_LOGIN: BackendError = { code: "not_signed_in", params: {} };
const FORBIDDEN: BackendError = { code: "forbidden", params: {} };
const notFound = (of: "user" | "campaign", id: string) =>
  fail({ code: "not_found", params: { of, id } });

/**
 * A backend inside the page, with the rules of the server: who can do what, and what the players can
 * receive. It owns `data`, and forgets everything when the page closes.
 */
export function createMemoryBackend(
  data: MemoryData,
  measureImage: (file: Blob) => Promise<ImageSize> = measure,
): MemoryBackend {
  let userId = data.currentUserId ?? null;
  let isOnline = true;
  const openTables = new Set<MemoryTable<unknown>>();
  const sessionListeners = new Set<Parameters<Backend["onSessionEnd"]>[0]>();
  const newId = () => crypto.randomUUID();
  /** Of each campaign: what was computed, and what the players see while their screen is frozen. */
  const sights = new Map<string, Sight>();
  const kept = new Map<string, PlayersView>();
  const sightOf = (campaignId: string) => {
    const sight = sights.get(campaignId) ?? new Sight();
    sights.set(campaignId, sight);
    return sight;
  };

  const refresh = () => {
    for (const table of openTables) table.refresh();
  };
  const currentUser = () => data.users.find(({ id, disabled }) => id === userId && !disabled);
  const findTable = (campaignId: string) =>
    data.tables.find(({ campaign }) => campaign.id === campaignId);
  const ownTable = (campaignId: string) => {
    const table = findTable(campaignId);
    return table && table.campaign.ownerId === currentUser()?.id ? table : undefined;
  };
  const replaceTable = (state: TableState) => {
    data.tables = shareTips(
      data.tables.map((table) => (table.campaign.id === state.campaign.id ? state : table)),
    );
    refresh();
  };
  const historyOf = (campaignId: string): MemoryHistory =>
    data.histories?.get(campaignId) ?? { revision: 0, steps: [] };
  const changeHistory = (campaignId: string, change?: HistoryChange) => {
    const { revision, steps } = historyOf(campaignId);
    const next =
      change && "added" in change
        ? trimSteps([...steps, change.added])
        : steps.filter(({ id }) => id !== change?.undoneId);
    data.histories = new Map(data.histories).set(campaignId, {
      revision: revision + 1,
      steps: next,
    });
  };
  const replaceKey = (id: string, key?: string) => {
    for (const [old, campaignId] of [...data.playersKeys]) {
      if (campaignId === id) data.playersKeys.delete(old);
    }
    if (key !== undefined) data.playersKeys.set(key, id);
    refresh();
  };
  const replaceUser = (user: MemoryUser) => {
    data.users = data.users.map((other) => (other.id === user.id ? user : other));
  };
  const endSession = () => {
    userId = null;
    refresh();
    for (const listener of sessionListeners) listener("ended");
  };

  /** Runs a request later, as a server does, and only for those who can make it. */
  const request = async <Value>(
    access: "anyone" | "user" | "gm" | "administrator",
    answer: (user: MemoryUser) => Result<Value> | Promise<Result<Value>>,
  ): Promise<Result<Value>> => {
    await Promise.resolve();
    if (!isOnline) return fail(LOST);
    const user = currentUser();
    if (!user && access !== "anyone") return fail(NO_LOGIN);
    if (access === "gm" && user?.role === "player") return fail(FORBIDDEN);
    if (access === "administrator" && user?.role !== "administrator") return fail(FORBIDDEN);
    return answer(user as MemoryUser);
  };

  const addUser = (input: CreateUserRequest, language?: Language): Result<PublicUser> => {
    const { name, role, password } = input;
    if (findUser(name)) return fail({ code: "name_taken", params: {} });
    const user = { id: newId(), name, role, password, disabled: false };
    data.users = [...data.users, { ...user, ...(language && { language }) }];
    return succeed(publicUser({ ...user, ...(language && { language }) }));
  };
  const findUser = (name: string) =>
    data.users.find((user) => user.name.toLowerCase() === name.toLowerCase());
  const logOut = () => {
    userId = null;
    refresh();
    return succeed(undefined);
  };

  const requests: Requests = {
    getSetupStatus: () =>
      request("anyone", () =>
        succeed({ needed: data.users.length === 0, configured: data.setupCode !== undefined }),
      ),
    setUp: (input) =>
      request("anyone", () => {
        const body = validate(setupRequestSchema, input);
        if (!body.ok) return body;
        const { code, name, password, language } = body.value;
        if (data.users.length > 0) return fail({ code: "setup_done", params: {} });
        if (data.setupCode === undefined) return fail({ code: "setup_not_configured", params: {} });
        if (code !== data.setupCode) return fail({ code: "wrong_setup_code", params: {} });
        const result = addUser({ name, password, role: "administrator" }, language);
        if (result.ok) userId = result.value.id;
        return result;
      }),
    logIn: (input) =>
      request("anyone", () => {
        const body = validate(loginRequestSchema, input);
        if (!body.ok) return body;
        const user = findUser(body.value.name);
        if (!user || user.disabled || user.password !== body.value.password) {
          return fail({ code: "wrong_credentials", params: {} });
        }
        userId = user.id;
        return succeed(publicUser(user));
      }),
    logOut: () => request("anyone", logOut),
    // There are no other devices.
    logOutEverywhere: () => request("user", logOut),
    getCurrentUser: () =>
      request("anyone", () => {
        const user = currentUser();
        return succeed(user ? publicUser(user) : null);
      }),
    changeOwnAccount: (input) =>
      request("user", (user) => {
        const body = validate(changeOwnAccountRequestSchema, input);
        if (!body.ok) return body;
        const changed = { ...user, language: body.value.language ?? undefined };
        replaceUser(changed);
        return succeed(publicUser(changed));
      }),
    changeOwnPassword: (input) =>
      request("user", (user) => {
        const body = validate(changeOwnPasswordRequestSchema, input);
        if (!body.ok) return body;
        if (user.password !== body.value.currentPassword) {
          return fail({ code: "wrong_password", params: {} });
        }
        replaceUser({ ...user, password: body.value.newPassword });
        return succeed(publicUser(user));
      }),

    listUsers: () =>
      request("administrator", () =>
        succeed({ users: data.users.map(publicUser), unreadable: [] }),
      ),
    createUser: (input) =>
      request("administrator", () => {
        const body = validate(createUserRequestSchema, input);
        return body.ok ? addUser(body.value) : body;
      }),
    changeUser: (id, input) =>
      request("administrator", () => {
        const body = validate(changeUserRequestSchema, input);
        if (!body.ok) return body;
        const user = data.users.find((other) => other.id === id);
        if (!user) return notFound("user", id);
        const changed = { ...user, ...body.value };
        const isActive = (other: MemoryUser) => other.role === "administrator" && !other.disabled;
        const hasOther = data.users.some((other) => other.id !== id && isActive(other));
        if (isActive(user) && !isActive(changed) && !hasOther) {
          return fail({ code: "last_administrator", params: {} });
        }
        replaceUser(changed);
        if (id === userId && (changed.disabled || changed.role !== user.role)) endSession();
        return succeed(publicUser(changed));
      }),
    setPassword: (id, input) =>
      request("administrator", () => {
        const body = validate(setPasswordRequestSchema, input);
        if (!body.ok) return body;
        const user = data.users.find((other) => other.id === id);
        if (!user) return notFound("user", id);
        replaceUser({ ...user, password: body.value.password });
        if (id === userId) endSession();
        return succeed(undefined);
      }),

    listCampaigns: () =>
      request("gm", (user) =>
        succeed({
          campaigns: data.tables
            .filter(({ campaign }) => campaign.ownerId === user.id)
            .map(({ campaign }) => summary(campaign)),
          unreadable: [],
        }),
      ),
    createCampaign: (input) =>
      request("gm", (user) => {
        const body = validate(createCampaignRequestSchema, input);
        if (!body.ok) return body;
        const { name, distanceUnit } = body.value;
        const language = user.language ?? "en";
        const state = emptyTable(
          campaignSchema.parse({
            id: newId(),
            ownerId: user.id,
            name,
            distanceUnit: distanceUnit ?? defaultDistanceUnit(language),
          }),
          newId(),
          language,
        );
        data.tables = shareTips([...data.tables, state]);
        return succeed(summary(state.campaign));
      }),
    changeCampaign: (id, input) =>
      request("gm", () => {
        const body = validate(changeCampaignRequestSchema, input);
        if (!body.ok) return body;
        const state = ownTable(id);
        if (!state) return notFound("campaign", id);
        const campaign = { ...state.campaign, ...body.value };
        replaceTable({ ...state, campaign });
        return succeed(summary(campaign));
      }),
    deleteCampaign: (id) =>
      request("gm", () => {
        if (!ownTable(id)) return notFound("campaign", id);
        data.tables = shareTips(data.tables.filter(({ campaign }) => campaign.id !== id));
        refresh();
        return succeed(undefined);
      }),

    getPlayersLink: (id) =>
      request("gm", () => {
        if (!ownTable(id)) return notFound("campaign", id);
        const link = [...data.playersKeys].find(([, campaignId]) => campaignId === id);
        return succeed(link?.[0] ?? null);
      }),
    createPlayersLink: (id) =>
      request("gm", () => {
        if (!ownTable(id)) return notFound("campaign", id);
        const key = newId();
        replaceKey(id, key);
        return succeed(key);
      }),
    revokePlayersLink: (id) =>
      request("gm", () => {
        if (!ownTable(id)) return notFound("campaign", id);
        replaceKey(id);
        return succeed(undefined);
      }),

    uploadImage: (campaignId, _kind, file, { onProgress, signal } = {}) =>
      request("gm", async () => {
        if (!ownTable(campaignId)) return notFound("campaign", campaignId);
        onProgress?.(0);
        const size = await measureImage(file).catch(() => null);
        if (signal?.aborted) return fail({ code: "cancelled", params: {} });
        if (!size) return fail({ code: "unsupported_image", params: {} });
        const { width, height } = size;
        const id = newId();
        data.images.set(id, { width, height, source: file });
        onProgress?.(1);
        return succeed({ id, width, height });
      }),
  };

  const connect = <Content>(
    read: () => Result<Content>,
    isSame?: (a: Content, b: Content) => boolean,
  ) => new MemoryTable<Content>(openTables, () => isOnline, read, isSame);

  const openGmTable = (campaignId: string): GmTable => {
    const table = connect(() => {
      if (!currentUser()) return fail(NO_LOGIN);
      const state = ownTable(campaignId);
      return state ? succeed(state) : notFound("campaign", campaignId);
    });
    const send = async (input: CommandInput): Promise<Result<{ createdIds: string[] }>> => {
      await Promise.resolve();
      if (!isOnline || table.getSnapshot().connection !== "connected") return fail(LOST);
      const parsed = parseCommand({ ...input, requestId: newId() });
      if (!parsed.ok) return fail(parsed.error);
      const user = currentUser();
      const state = ownTable(campaignId);
      if (!user || !canSend(user.role, parsed.command.type)) return fail(FORBIDDEN);
      if (!state) return notFound("campaign", campaignId);
      const findImage = (id: string) => data.images.get(id);
      const { revision, steps } = historyOf(campaignId);
      const readLast = (count: number) => steps.slice(-count).reverse();
      const history = { revision, readLast };
      const sight = sightOf(campaignId);
      const result = applyCommand(state, parsed.command, { newId, findImage, history, sight });
      if (!result.ok) return fail(result.error);
      if (result.state !== state) {
        if (!isFrozen(result.state)) kept.delete(campaignId);
        else if (!isFrozen(state)) kept.set(campaignId, playersView(state, sight));
        changeHistory(campaignId, result.history);
        replaceTable(result.state);
      }
      return succeed({ createdIds: result.createdIds });
    };
    return {
      getSnapshot: table.getSnapshot,
      subscribe: table.subscribe,
      imageSource: (id) => (table.getSnapshot().content ? data.images.get(id)?.source : undefined),
      send,
    };
  };

  const openPlayersTable = (key: string): PlayersTable => {
    let allowed = new Set<string>();
    const table: MemoryTable<PlayersView> = connect<PlayersView>(
      () => {
        const state = findTable(data.playersKeys.get(key) ?? "");
        if (!state) {
          allowed = new Set();
          return fail({ code: "link_not_valid", params: {} });
        }
        const { id } = state.campaign;
        let view = playersView(state, sightOf(id));
        const last = kept.get(id);
        if (view.stage === "frozen" && last && !table.getSnapshot().content) {
          // As the server does for a screen that opens now. Later, so that the page has shown the first one.
          view = last;
          setTimeout(() => table.refresh());
        }
        // A frozen screen keeps its last image.
        if (view.stage !== "frozen") allowed = playersFileIds(view);
        return succeed(view);
      },
      // Otherwise the screen would learn that something private has changed.
      (a, b) => JSON.stringify(a) === JSON.stringify(b),
    );
    return {
      getSnapshot: table.getSnapshot,
      subscribe: table.subscribe,
      imageSource: (id) => (allowed.has(id) ? data.images.get(id)?.source : undefined),
    };
  };

  return {
    requests,
    openGmTable,
    openPlayersTable,
    onSessionEnd: (listener) => {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    setOnline: (next) => {
      isOnline = next;
      refresh();
    },
    endSession,
    refresh,
  };
}

/** Reads its content from the data, and tells its listeners when it changed. */
class MemoryTable<Content> implements Omit<Table<Content>, "imageSource"> {
  #snapshot: TableSnapshot<Content> = { connection: "connecting", content: null, error: null };
  readonly #listeners = new Set<() => void>();
  readonly #openTables: Set<MemoryTable<unknown>>;
  readonly #isOnline: () => boolean;
  readonly #read: () => Result<Content>;
  readonly #isSame: (a: Content, b: Content) => boolean;

  constructor(
    openTables: Set<MemoryTable<unknown>>,
    isOnline: () => boolean,
    read: () => Result<Content>,
    isSame: (a: Content, b: Content) => boolean = Object.is,
  ) {
    this.#openTables = openTables;
    this.#isOnline = isOnline;
    this.#read = read;
    this.#isSame = isSame;
  }

  readonly getSnapshot = () => this.#snapshot;

  readonly subscribe = (listener: () => void) => {
    // So that the same function can be given twice.
    const entry = () => listener();
    this.#listeners.add(entry);
    if (this.#listeners.size === 1) {
      this.#openTables.add(this as MemoryTable<unknown>);
      queueMicrotask(() => this.refresh());
    }
    return () => {
      this.#listeners.delete(entry);
      if (this.#listeners.size > 0) return;
      this.#openTables.delete(this as MemoryTable<unknown>);
      if (this.#snapshot.connection !== "closed") {
        this.#snapshot = { ...this.#snapshot, connection: "connecting" };
      }
    };
  };

  refresh(): void {
    const { connection, content } = this.#snapshot;
    if (this.#listeners.size === 0 || connection === "closed") return;
    if (!this.#isOnline()) {
      if (connection === "connected") this.#publish({ connection: "reconnecting", content, error: null }); // prettier-ignore
      return;
    }
    const result = this.#read();
    if (!result.ok) {
      this.#publish({ connection: "closed", content: null, error: result.error });
      return;
    }
    const isSame = content !== null && this.#isSame(content, result.value);
    if (isSame && connection === "connected") return;
    this.#publish({
      connection: "connected",
      content: isSame ? content : result.value,
      error: null,
    });
  }

  #publish(snapshot: TableSnapshot<Content>): void {
    this.#snapshot = snapshot;
    for (const listener of [...this.#listeners]) listener();
  }
}

/** As many as the server keeps, and always the last one. */
function trimSteps(steps: readonly UndoStep[]): UndoStep[] {
  const kept: UndoStep[] = [];
  let length = 0;
  for (const step of steps.slice(-MAX_UNDO_STEPS).reverse()) {
    length += JSON.stringify(step).length;
    if (kept.length > 0 && length > MAX_UNDO_LENGTH) break;
    kept.unshift(step);
  }
  return kept;
}

/** The general tips of a campaign are also for the others of its owner. */
const shareTips = (tables: readonly TableState[]): TableState[] =>
  tables.map((table) => {
    const otherGeneralTips: Tip[] = tables
      .filter(
        ({ campaign: { id, ownerId } }) =>
          id !== table.campaign.id && ownerId === table.campaign.ownerId,
      )
      .flatMap(({ campaign }) => campaign.tips.filter(({ scope }) => scope === "general"));
    const isSame = JSON.stringify(otherGeneralTips) === JSON.stringify(table.otherGeneralTips);
    return isSame ? table : { ...table, otherGeneralTips };
  });

/** As on the server. */
const isFrozen = ({ session }: TableState) =>
  session.visionMode === "frozen" && !session.curtain.lowered;

const publicUser = (user: MemoryUser): PublicUser =>
  toPublicUser({ ...user, passwordHash: "none" });

const summary = ({ id, name, distanceUnit }: CampaignSummary): CampaignSummary => ({
  id,
  name,
  distanceUnit,
});

function emptyTable(
  campaign: TableState["campaign"],
  sessionId: string,
  playersScreenLanguage: TableState["session"]["playersScreenLanguage"],
): TableState {
  return {
    campaign,
    otherGeneralTips: [],
    session: sessionSchema.parse({
      id: sessionId,
      campaignId: campaign.id,
      curtain: { lowered: false },
      playersScreenLanguage,
    }),
    tokens: [],
    creatures: [],
    scenes: [],
    monsterTemplates: [],
    explorations: [],
  };
}

async function measure(file: Blob): Promise<ImageSize> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = bitmap;
  bitmap.close();
  return { width, height };
}
