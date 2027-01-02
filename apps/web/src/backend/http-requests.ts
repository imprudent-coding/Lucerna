import {
  campaignResponseSchema,
  campaignsResponseSchema,
  errorResponseSchema,
  imageResponseSchema,
  parseEntity,
  playersLinkResponseSchema,
  setupStatusSchema,
  userResponseSchema,
  usersResponseSchema,
} from "@lucerna/schema";
import type { BackendError, Requests, Result } from "./backend.ts";

const TIMEOUT_MS = 30_000;
/** The server waits 5 minutes for a file, and then must convert it. */
const UPLOAD_TIMEOUT_MS = 10 * 60_000;

interface Options {
  fetch?: typeof fetch;
  createUpload?: () => XMLHttpRequest;
  /** Runs before each request that needs a login, which is not made if this fails. */
  confirmUser?: () => Promise<Result>;
  /** An answer says that there is no login any more. */
  onSessionEnd: () => void;
}

/** Reads the body of a success. */
type Read<Value> = (text: string) => Result<Value>;

const fail = (
  code: "connection_lost" | "cancelled" | "disk_full" | "internal_error" | "request_too_large",
) => ({
  ok: false as const,
  error: { code, params: {} } satisfies BackendError,
});

/** The routes of the server this page comes from: see docs/decisions/0015 and 0017. */
export function createHttpRequests({
  fetch: send = (...args) => fetch(...args),
  // `fetch` does not tell how much of a file was sent.
  createUpload = () => new XMLHttpRequest(),
  confirmUser = () => Promise.resolve({ ok: true, value: undefined }),
  onSessionEnd,
}: Options): Requests {
  const request = async <Value>(
    method: string,
    path: string,
    read: Read<Value>,
    input?: object,
  ): Promise<Result<Value>> => {
    try {
      const response = await send(`/api/${path}`, {
        method,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        ...(input && {
          body: JSON.stringify(input),
          headers: { "Content-Type": "application/json" },
        }),
      });
      return readAnswer(response.status, await response.text(), read);
    } catch {
      return fail("connection_lost");
    }
  };

  const withSession = <Value>(result: Result<Value>): Result<Value> => {
    if (!result.ok && result.error.code === "not_signed_in") onSessionEnd();
    return result;
  };
  /** A request that needs a login. */
  const ask = async <Value>(...args: Parameters<typeof request<Value>>): Promise<Result<Value>> => {
    const user = await confirmUser();
    return user.ok ? withSession(await request(...args)) : user;
  };

  const upload = <Value>(
    path: string,
    file: Blob,
    read: Read<Value>,
    { onProgress, signal }: NonNullable<Parameters<Requests["uploadImage"]>[3]> = {},
  ) =>
    new Promise<Result<Value>>((resolve) => {
      if (signal?.aborted) return resolve(fail("cancelled"));
      const xhr = createUpload();
      const abort = () => xhr.abort();
      const settle = (result: Result<Value>) => {
        signal?.removeEventListener("abort", abort);
        resolve(result);
      };
      signal?.addEventListener("abort", abort);
      xhr.upload.onprogress = ({ lengthComputable, loaded, total }) => {
        if (lengthComputable && total > 0) onProgress?.(loaded / total);
      };
      xhr.onload = () => settle(readAnswer(xhr.status, xhr.responseText, read));
      xhr.onabort = () => settle(fail("cancelled"));
      xhr.onerror = xhr.ontimeout = () => settle(fail("connection_lost"));
      xhr.open("POST", `/api/${path}`);
      xhr.timeout = UPLOAD_TIMEOUT_MS;
      xhr.send(file);
    });

  const user = (id: string) => `users/${encodeURIComponent(id)}`;
  const campaign = (id: string) => `campaigns/${encodeURIComponent(id)}`;

  return {
    getSetupStatus: () => request("GET", "setup", readSetup),
    setUp: (input) => request("POST", "setup", readUser, input),
    logIn: (input) => request("POST", "login", readUser, input),
    logOut: () => request("POST", "logout", readNothing),
    logOutEverywhere: () => ask("POST", "logout-everywhere", readNothing),
    getCurrentUser: async () => {
      const result = await request("GET", "me", readUser);
      const isLoggedOut = !result.ok && result.error.code === "not_signed_in";
      return isLoggedOut ? { ok: true, value: null } : result;
    },
    changeOwnAccount: (input) => ask("PATCH", "me", readUser, input),
    changeOwnPassword: (input) => ask("PUT", "me/password", readUser, input),

    listUsers: () => ask("GET", "users", readUsers),
    createUser: (input) => ask("POST", "users", readUser, input),
    changeUser: (id, changes) => ask("PATCH", user(id), readUser, changes),
    setPassword: (id, input) => ask("PUT", `${user(id)}/password`, readNothing, input),

    listCampaigns: () => ask("GET", "campaigns", readCampaigns),
    createCampaign: (input) => ask("POST", "campaigns", readCampaign, input),
    changeCampaign: (id, changes) => ask("PATCH", campaign(id), readCampaign, changes),
    deleteCampaign: (id) => ask("DELETE", campaign(id), readNothing),

    getPlayersLink: (id) => ask("GET", `${campaign(id)}/players-link`, readLink),
    createPlayersLink: (id) => ask("POST", `${campaign(id)}/players-link`, readNewLink),
    revokePlayersLink: (id) => ask("DELETE", `${campaign(id)}/players-link`, readNothing),

    uploadImage: async (campaignId, kind, file, options) => {
      const user = await confirmUser();
      if (!user.ok) return user;
      const name = file instanceof File ? file.name : "";
      const query = new URLSearchParams({ kind, name }).toString();
      const path = `${campaign(campaignId)}/images?${query}`;
      return withSession(await upload(path, file, readImage, options));
    },
  };
}

function readAnswer<Value>(status: number, text: string, read: Read<Value>): Result<Value> {
  if (status >= 200 && status < 300) return read(text);
  if (status === 507) return fail("disk_full");
  const result = parseEntity(errorResponseSchema, parseJson(text));
  if (result.ok) {
    const { error } = result.entity;
    // The schema does not look inside them.
    const isBroken = error.code === "invalid_message" && !error.params.errors.every(isSceneError);
    return isBroken ? fail("internal_error") : { ok: false, error };
  }
  // From a proxy in front of the server, which does not know these errors.
  if (status === 413) return fail("request_too_large");
  return fail(status >= 502 && status <= 504 ? "connection_lost" : "internal_error");
}

const readBody =
  <Body extends object, Value>(
    schema: Parameters<typeof parseEntity<Body>>[0],
    toValue: (body: Body) => Value,
  ): Read<Value> =>
  (text) => {
    const result = parseEntity(schema, parseJson(text));
    return result.ok ? { ok: true, value: toValue(result.entity) } : fail("internal_error");
  };

const readNothing: Read<void> = () => ({ ok: true, value: undefined });
const readSetup = readBody(setupStatusSchema, (status) => status);
const readUser = readBody(userResponseSchema, ({ user }) => user);
const readUsers = readBody(usersResponseSchema, (users) => users);
const readCampaign = readBody(campaignResponseSchema, ({ campaign }) => campaign);
const readCampaigns = readBody(campaignsResponseSchema, (campaigns) => campaigns);
const readLink = readBody(playersLinkResponseSchema, ({ key }) => key);
const readNewLink: Read<string> = (text) => {
  const result = readLink(text);
  if (!result.ok) return result;
  return result.value === null ? fail("internal_error") : { ok: true, value: result.value };
};
const readImage = readBody(imageResponseSchema, ({ image: { id, width, height } }) => ({
  id,
  width,
  height,
}));

function isSceneError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, path, params } = error as Record<string, unknown>;
  return (
    typeof code === "string" && Array.isArray(path) && typeof params === "object" && params !== null
  );
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // Not an object, so every schema refuses it.
    return null;
  }
}
