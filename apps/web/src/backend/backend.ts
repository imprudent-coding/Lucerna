import type {
  ApiError,
  CampaignsResponse,
  CampaignSummary,
  ChangeCampaignRequest,
  ChangeOwnAccountRequest,
  ChangeOwnPasswordRequest,
  ChangeUserRequest,
  Command,
  CreateCampaignRequest,
  CreateUserRequest,
  ImageKind,
  ImageSize,
  LoginRequest,
  PlayersView,
  ProtocolError,
  PublicUser,
  SetPasswordRequest,
  SetupRequest,
  SetupStatus,
  TableState,
  UsersResponse,
} from "@lucerna/schema";
import type { ImageSource } from "../rendering/map-view.ts";

// All that the screens know of the server. See docs/decisions/0016 before changing it.

/** Errors that the server does not send. Each one needs a text in `errors`. */
interface ClientError {
  code:
    /** There was no answer, so it is not known whether the request had an effect. */
    | "connection_lost"
    | "cancelled"
    /** The server answered with the status 507. Nothing was saved. */
    | "disk_full";
  params: Record<string, never>;
}

export type BackendError = ApiError | ProtocolError | ClientError;

export type Result<Value = void> = { ok: true; value: Value } | { ok: false; error: BackendError };

export interface UploadedImage extends ImageSize {
  readonly id: string;
}

/**
 * The routes under `/api`, with the limits of their schemas. The promises are never rejected: a
 * failure is a result.
 */
export interface Requests {
  getSetupStatus(): Promise<Result<SetupStatus>>;
  /** Creates the administrator, and logs in. */
  setUp(input: SetupRequest): Promise<Result<PublicUser>>;
  logIn(input: LoginRequest): Promise<Result<PublicUser>>;
  logOut(): Promise<Result>;
  /** On every device, this one too. */
  logOutEverywhere(): Promise<Result>;
  /** Null without a login, instead of `not_signed_in`. */
  getCurrentUser(): Promise<Result<PublicUser | null>>;
  changeOwnAccount(input: ChangeOwnAccountRequest): Promise<Result<PublicUser>>;
  /** The other devices must log in again. */
  changeOwnPassword(input: ChangeOwnPasswordRequest): Promise<Result<PublicUser>>;

  listUsers(): Promise<Result<UsersResponse>>;
  createUser(input: CreateUserRequest): Promise<Result<PublicUser>>;
  /** A new role and disabling end the sessions of the user. */
  changeUser(id: string, changes: ChangeUserRequest): Promise<Result<PublicUser>>;
  /** It ends the sessions of the user. */
  setPassword(id: string, input: SetPasswordRequest): Promise<Result>;

  /** Those of the current user. */
  listCampaigns(): Promise<Result<CampaignsResponse>>;
  createCampaign(input: CreateCampaignRequest): Promise<Result<CampaignSummary>>;
  /** The name, the distance unit, or both. */
  changeCampaign(id: string, changes: ChangeCampaignRequest): Promise<Result<CampaignSummary>>;
  deleteCampaign(id: string): Promise<Result>;

  /** The key for the address of the players' screen, or null if the campaign has no link. */
  getPlayersLink(campaignId: string): Promise<Result<string | null>>;
  /** A new key. The old one stops working, and its screens close. */
  createPlayersLink(campaignId: string): Promise<Result<string>>;
  /** Its screens close. */
  revokePlayersLink(campaignId: string): Promise<Result>;

  uploadImage(
    campaignId: string,
    kind: ImageKind,
    /** A `File` gives its name too, which can suggest the grid. */
    file: Blob,
    options?: {
      /** The part that was sent, from 0 to 1. The conversion on the server comes after it. */
      onProgress?: (progress: number) => void;
      signal?: AbortSignal;
    },
  ): Promise<Result<UploadedImage>>;
}

export interface TableSnapshot<Content> {
  /** `closed` is final, and has an `error`. The others recover without help. */
  readonly connection: "connecting" | "connected" | "reconnecting" | "closed";
  /** The last content received. It stays during a reconnection, and is null after the closing. */
  readonly content: Content | null;
  readonly error: BackendError | null;
}

/** The running table of one campaign. It is connected while there is at least one listener. */
export interface Table<Content> {
  /** The same object until something changes. The functions can be used without the table. */
  readonly getSnapshot: () => TableSnapshot<Content>;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * What to load for a file named in the content, always the same value for a file. Undefined if this
   * screen cannot have it.
   */
  readonly imageSource: (fileId: string) => ImageSource | undefined;
}

type WithoutRequestId<Any> = Any extends Command ? Omit<Any, "requestId"> : never;
/** The backend chooses the `requestId`. */
export type CommandInput = WithoutRequestId<Command>;

export interface GmTable extends Table<TableState> {
  /**
   * The promise always settles, with `connection_lost` if the answer cannot arrive any more, and is
   * never rejected. When it is accepted, the content already has the change.
   */
  send(command: CommandInput): Promise<Result<{ createdIds: readonly string[] }>>;
}

export type PlayersTable = Table<PlayersView>;

/** `ended`: it expired, or the account changed. `replaced`: another window logged in as someone else. */
export type SessionEndReason = "ended" | "replaced";

export interface Backend {
  readonly requests: Requests;
  openGmTable(campaignId: string): GmTable;
  /** The key is a secret: it never goes into the address of a request. */
  openPlayersTable(key: string): PlayersTable;
  /** The login ended without `logOut`. */
  onSessionEnd(listener: (reason: SessionEndReason) => void): () => void;
}
