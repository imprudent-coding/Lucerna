import {
  campaignSchema,
  canSend,
  parseCommand,
  parseEntity,
  publicUserSchema,
  sessionSchema,
  toPublicUser,
  type ImageSize,
  type PlayersView,
  type PublicUser,
  type TableState,
} from "@lucerna/schema";
import { applyCommand, playersFileIds, playersView } from "@lucerna/table";
import type {
  Backend,
  BackendError,
  CampaignSummary,
  CommandInput,
  GmTable,
  PlayersTable,
  Requests,
  Result,
  Table,
  TableSnapshot,
} from "./backend.ts";

const MIN_PASSWORD_LENGTH = 8;

/** The password is in clear: nothing here is a real account. */
export type MemoryUser = PublicUser & { password: string };

export interface MemoryData {
  setupCode: string;
  users: MemoryUser[];
  tables: TableState[];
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
const NO_LOGIN: BackendError = { code: "not_logged_in", params: {} };
const NO_CAMPAIGN: BackendError = { code: "campaign_not_found", params: {} };
const FORBIDDEN: BackendError = { code: "forbidden", params: {} };
const NOT_APPLICABLE: BackendError = { code: "not_applicable", params: {} };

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
  const sessionListeners = new Set<() => void>();
  const newId = () => crypto.randomUUID();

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
    data.tables = data.tables.map((table) =>
      table.campaign.id === state.campaign.id ? state : table,
    );
    refresh();
  };
  const replaceUser = (user: MemoryUser) => {
    data.users = data.users.map((other) => (other.id === user.id ? user : other));
  };
  const endSession = () => {
    userId = null;
    refresh();
    for (const listener of sessionListeners) listener();
  };

  /** Runs a request later, as a server does, and only for those who can make it. */
  const request = async <Value>(
    access: "anyone" | "user" | "administrator",
    answer: (user: MemoryUser) => Result<Value> | Promise<Result<Value>>,
  ): Promise<Result<Value>> => {
    await Promise.resolve();
    if (!isOnline) return fail(LOST);
    const user = currentUser();
    if (!user && access !== "anyone") return fail(NO_LOGIN);
    if (access === "administrator" && user?.role !== "administrator") return fail(FORBIDDEN);
    return answer(user as MemoryUser);
  };

  const addUser = (fields: Pick<MemoryUser, "name" | "password" | "role">): Result<PublicUser> => {
    const user = validate(publicUserSchema, { id: newId(), name: fields.name, role: fields.role });
    if (!user.ok) return user;
    if (fields.password.length < MIN_PASSWORD_LENGTH) return fail(tooShort());
    if (findUser(user.value.name)) return fail({ code: "name_taken", params: {} });
    data.users = [...data.users, { ...user.value, password: fields.password }];
    return user;
  };
  const findUser = (name: string) =>
    data.users.find((user) => user.name.toLowerCase() === name.trim().toLowerCase());

  const requests: Requests = {
    getSetupStatus: () => request("anyone", () => succeed({ isNeeded: data.users.length === 0 })),
    setUp: ({ code, name, password }) =>
      request("anyone", () => {
        if (data.users.length > 0) return fail(NOT_APPLICABLE);
        if (code !== data.setupCode) return fail({ code: "wrong_setup_code", params: {} });
        const result = addUser({ name, password, role: "administrator" });
        if (result.ok) userId = result.value.id;
        return result;
      }),
    logIn: ({ name, password }) =>
      request("anyone", () => {
        const user = findUser(name);
        if (!user || user.disabled || user.password !== password) {
          return fail({ code: "wrong_credentials", params: {} });
        }
        userId = user.id;
        return succeed(publicUser(user));
      }),
    logOut: () =>
      request("anyone", () => {
        userId = null;
        refresh();
        return succeed(undefined);
      }),
    getCurrentUser: () =>
      request("anyone", () => {
        const user = currentUser();
        return succeed(user ? publicUser(user) : null);
      }),
    changeLanguage: (language) =>
      request("user", (user) => {
        const changed = { ...user, language };
        replaceUser(changed);
        return succeed(publicUser(changed));
      }),
    changePassword: ({ current, next }) =>
      request("user", (user) => {
        if (user.password !== current) return fail({ code: "wrong_password", params: {} });
        if (next.length < MIN_PASSWORD_LENGTH) return fail(tooShort());
        replaceUser({ ...user, password: next });
        return succeed(undefined);
      }),

    listUsers: () => request("administrator", () => succeed(data.users.map(publicUser))),
    createUser: (input) => request("administrator", () => addUser(input)),
    updateUser: (id, changes) =>
      request("administrator", () => {
        const user = data.users.find((other) => other.id === id);
        if (!user) return fail({ code: "user_not_found", params: {} });
        const { password } = changes;
        if (password !== undefined && password.length < MIN_PASSWORD_LENGTH)
          return fail(tooShort());
        const changed = { ...user, ...changes };
        const isLast = !data.users.some(
          (other) => other.id !== id && other.role === "administrator" && !other.disabled,
        );
        // Nobody could manage the accounts any more.
        if (isLast && (changed.disabled || changed.role !== "administrator")) {
          return fail(NOT_APPLICABLE);
        }
        replaceUser(changed);
        if (id === userId && (changed.disabled || password !== undefined)) endSession();
        return succeed(publicUser(changed));
      }),

    listCampaigns: () =>
      request("user", (user) =>
        succeed(
          data.tables
            .filter(({ campaign }) => campaign.ownerId === user.id)
            .map(({ campaign }) => summary(campaign)),
        ),
      ),
    createCampaign: (input) =>
      request("user", (user) => {
        if (user.role === "player") return fail(FORBIDDEN);
        const campaign = validate(campaignSchema, { ...input, id: newId(), ownerId: user.id });
        if (!campaign.ok) return campaign;
        const state = emptyTable(campaign.value, newId(), user.language ?? "en");
        data.tables = [...data.tables, state];
        return succeed(summary(campaign.value));
      }),
    updateCampaign: (id, changes) =>
      request("user", () => {
        const state = ownTable(id);
        if (!state) return fail(NO_CAMPAIGN);
        const campaign = validate(campaignSchema, { ...state.campaign, ...changes });
        if (!campaign.ok) return campaign;
        replaceTable({ ...state, campaign: campaign.value });
        return succeed(summary(campaign.value));
      }),
    deleteCampaign: (id) =>
      request("user", () => {
        if (!ownTable(id)) return fail(NO_CAMPAIGN);
        data.tables = data.tables.filter(({ campaign }) => campaign.id !== id);
        refresh();
        return succeed(undefined);
      }),

    uploadImage: (campaignId, file, { onProgress, signal } = {}) =>
      request("user", async () => {
        if (!ownTable(campaignId)) return fail(NO_CAMPAIGN);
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
      return state ? succeed(state) : fail(NO_CAMPAIGN);
    });
    const send = async (input: CommandInput): Promise<Result<{ createdIds: string[] }>> => {
      await Promise.resolve();
      if (!isOnline || table.getSnapshot().connection !== "connected") return fail(LOST);
      const parsed = parseCommand({ ...input, requestId: newId() });
      if (!parsed.ok) return fail(parsed.error);
      const user = currentUser();
      const state = ownTable(campaignId);
      if (!user || !canSend(user.role, parsed.command.type)) return fail(FORBIDDEN);
      if (!state) return fail(NO_CAMPAIGN);
      const findImage = (id: string) => data.images.get(id);
      const result = applyCommand(state, parsed.command, { newId, findImage });
      if (!result.ok) return fail(result.error);
      if (result.state !== state) replaceTable(result.state);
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
    const table = connect<PlayersView>(
      () => {
        const state = findTable(data.playersKeys.get(key) ?? "");
        if (!state) {
          allowed = new Set();
          return fail({ code: "link_not_valid", params: {} });
        }
        const view = playersView(state);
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

const tooShort = (): BackendError => ({
  code: "password_too_short",
  params: { min: MIN_PASSWORD_LENGTH },
});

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
