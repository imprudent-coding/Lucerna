import { scryptSync } from "node:crypto";
import { request } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import {
  campaignsResponseSchema,
  errorResponseSchema,
  SESSION_ENDED,
  userResponseSchema,
  usersResponseSchema,
  type Role,
} from "@lucerna/schema";
import { beforeAll, describe, expect, onTestFinished, test, vi } from "vitest";
import { createRoutes } from "../src/api/index.ts";
import { openDatabase, type Database } from "../src/database.ts";
import { BusyError, hashPassword, verifyPassword } from "../src/passwords.ts";
import {
  createLogin,
  createUser,
  findLogin,
  LOGIN_DURATION_MS,
  MAX_LOGINS,
  readUser,
  updateUser,
} from "../src/storage/index.ts";
import { openReady, open as openSocket, start, temporaryFolder } from "./helpers.ts";

// The real one, which a test can make fail.
vi.mock("../src/passwords.ts", async (importActual) => {
  const actual = await importActual<typeof import("../src/passwords.ts")>();
  return {
    ...actual,
    hashPassword: vi.fn(actual.hashPassword),
    verifyPassword: vi.fn(actual.verifyPassword),
  };
});

const CODE = "the code of the configuration";
const PASSWORD = "correct horse battery";
const NEW_PASSWORD = "another long password";
let passwordHash: string;
beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD, "known");
});

interface Options {
  cookie?: string | undefined;
  body?: unknown;
  /** Null for none. */
  origin?: string | null;
  headers?: Record<string, string>;
}
interface ApiAnswer {
  status: number | undefined;
  headers: Record<string, string | string[] | undefined>;
  text: string;
  /** All the cookies that it sets, ready to be sent back. */
  cookie: string;
}

/** Sends a request like the page would, unless told otherwise. */
function call(port: number, route: string, options: Options = {}): Promise<ApiAnswer> {
  const [method, path] = route.split(" ");
  const { cookie, body, origin = `http://127.0.0.1:${port}` } = options;
  const content = typeof body === "string" ? body : body === undefined ? "" : JSON.stringify(body);
  const headers = {
    // Node leaves it out for some methods.
    ...(!options.headers?.["Transfer-Encoding"] && {
      "Content-Length": String(Buffer.byteLength(content)),
    }),
    ...(origin !== null && { Origin: origin }),
    ...(cookie !== undefined && { Cookie: cookie }),
    ...options.headers,
  };
  return new Promise((resolve, reject) => {
    const target = { host: "127.0.0.1", port, path, method, headers, agent: false };
    const sent = request(target, (response) => {
      let text = "";
      response.setEncoding("utf8").on("data", (chunk: string) => (text += chunk));
      response.on("end", () => {
        const cookies = response.headers["set-cookie"] ?? [];
        resolve({
          status: response.statusCode,
          headers: response.headers,
          text,
          cookie: cookies.map((line) => line.split(";")[0]).join("; "),
        });
      });
    });
    sent.on("error", reject);
    sent.end(content);
  });
}

const failure = (status: number, code: string, params: object = {}) => ({
  status,
  text: JSON.stringify({ error: { code, params } }),
});
const json = (answer: ApiAnswer) => JSON.parse(answer.text) as unknown;
const idOf = (answer: ApiAnswer) => Object.values(json(answer) as Record<string, { id: string }>)[0]!.id; // prettier-ignore

/** A server with an account for each role, whose name is its id. */
async function startWithUsers(options: Parameters<typeof start>[0] = {}) {
  const dataDir = options.dataDir ?? temporaryFolder();
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  const add = (id: string, role: Role) => {
    createUser(database, { id, name: id, role, disabled: false, passwordHash });
    return `lucerna_session=${createLogin(database, id)}`;
  };
  const admin = add("admin", "administrator");
  const gm = add("gm", "gm");
  const player = add("player", "player");
  const server = await start({ ...options, dataDir });
  return { ...server, dataDir, database, add, admin, gm, player };
}

const isSignedIn = async (port: number, cookie: string) =>
  (await call(port, "GET /api/me", { cookie })).status === 200;

/** Stops the clock of the limits, so that no attempt comes back on a slow computer. */
function stopClock() {
  vi.useFakeTimers({ toFake: ["performance"] });
  onTestFinished(() => void vi.useRealTimers());
}

// Who may call what

const ANYONE = ["nobody", "player", "gm", "administrator"];
const SIGNED_IN = ["player", "gm", "administrator"];
const GM = ["gm", "administrator"];
const ADMINISTRATOR = ["administrator"];

/** Every route must be here, with who may call it. */
const ACCESS: Record<string, string[]> = {
  "GET /api/setup": ANYONE,
  "POST /api/setup": ANYONE,
  "POST /api/login": ANYONE,
  "POST /api/logout": ANYONE,
  "POST /api/logout-everywhere": SIGNED_IN,
  "GET /api/me": SIGNED_IN,
  "PATCH /api/me": SIGNED_IN,
  "PUT /api/me/password": SIGNED_IN,
  "GET /api/users": ADMINISTRATOR,
  "POST /api/users": ADMINISTRATOR,
  "PATCH /api/users/:id": ADMINISTRATOR,
  "PUT /api/users/:id/password": ADMINISTRATOR,
  "GET /api/campaigns": GM,
  "POST /api/campaigns": GM,
  "PATCH /api/campaigns/:id": GM,
  "DELETE /api/campaigns/:id": GM,
  "POST /api/campaigns/:id/images": GM,
  "GET /api/campaigns/:id/images/:itemId": GM,
  "GET /api/campaigns/:id/players-link": GM,
  "POST /api/campaigns/:id/players-link": GM,
  "DELETE /api/campaigns/:id/players-link": GM,
  "POST /api/players-screens": ANYONE,
  "GET /api/players-screens/:id/images/:itemId": ANYONE,
};

test("every route says who may call it", () => {
  const database = openDatabase(temporaryFolder());
  onTestFinished(() => void database.close());
  const routes = createRoutes({
    database,
    readClient: () => ({ address: "::1", secure: false }),
    allowedOrigins: [],
    setupCode: undefined,
    imageFolder: "",
    tables: {
      reload: () => {},
      close: () => {},
      closePlayers: () => {},
      closePlayersOf: () => {},
      viewOfPlayers: () => undefined,
    },
    checkPlayersKey: () => ({ seconds: 0 }),
    endSockets: () => {},
  });
  expect(routes.map(({ method, path }) => `${method} ${path}`).sort()).toEqual(
    Object.keys(ACCESS).sort(),
  );
});

test.each(Object.entries(ACCESS))("%s is for the right roles", async (route, allowed) => {
  const target = route.replace(/:\w+/g, "missing");
  const { port, admin, gm, player } = await startWithUsers();
  const callers = { nobody: undefined, player, gm, administrator: admin };
  for (const [role, cookie] of Object.entries(callers)) {
    // An empty body is not valid, so that the routes do nothing beyond the check.
    const answer = await call(port, target, { cookie });
    if (allowed.includes(role)) {
      expect([200, 204, 400, 404], role).toContain(answer.status);
    } else if (cookie === undefined) {
      expect(answer, role).toMatchObject(failure(401, "not_signed_in"));
    } else expect(answer, role).toMatchObject(failure(403, "forbidden"));
    expect(answer.headers["cache-control"]).toBe("no-store");
    expect(answer.headers["x-content-type-options"]).toBe("nosniff");
  }
});

const CHANGES = Object.keys(ACCESS).filter((route) => !route.startsWith("GET "));

test.each(CHANGES)("%s refuses the pages of other sites", async (route) => {
  const target = route.replace(/:\w+/g, "missing");
  const { port, admin } = await startWithUsers();
  const own = `http://127.0.0.1:${port}`;
  const site = (value: string) => ({ headers: { "Sec-Fetch-Site": value } });
  for (const options of [
    { origin: null },
    { origin: "null" },
    { origin: "https://evil.example" },
    { origin: "http://127.0.0.1:1" },
    { origin: own, ...site("cross-site") },
    { origin: own, ...site("same-site") },
    { origin: own, ...site("none") },
  ]) {
    const answer = await call(port, target, { cookie: admin, ...options });
    expect(answer, JSON.stringify(options)).toMatchObject(failure(403, "wrong_origin"));
  }
  expect(await isSignedIn(port, admin)).toBe(true);
  const same = await call(port, target, { cookie: admin, ...site("same-origin") });
  expect(same.text).not.toContain("wrong_origin");
});

// First start

const SETUP = { code: CODE, name: "Ada", password: PASSWORD };

test("the setup code creates the first administrator, once", async () => {
  const { port } = await start({ setupCode: CODE });
  expect(json(await call(port, "GET /api/setup"))).toEqual({ needed: true, configured: true });
  const wrong = await call(port, "POST /api/setup", { body: { ...SETUP, code: `${CODE}x` } });
  expect(wrong).toMatchObject(failure(403, "wrong_setup_code"));
  expect(wrong.cookie).toBe("");

  const answer = await call(port, "POST /api/setup", { body: { ...SETUP, language: "it" } });
  expect(answer.status).toBe(201);
  expect(userResponseSchema.parse(json(answer)).user).toMatchObject({
    name: "Ada",
    role: "administrator",
    language: "it",
    disabled: false,
  });
  expect(await isSignedIn(port, answer.cookie)).toBe(true);

  expect(json(await call(port, "GET /api/setup"))).toEqual({ needed: false, configured: true });
  const again = await call(port, "POST /api/setup", { body: { ...SETUP, name: "Bob" } });
  expect(again).toMatchObject(failure(409, "setup_done"));
});

test("two requests at the same time make one administrator", async () => {
  const dataDir = temporaryFolder();
  const { port } = await start({ dataDir, setupCode: CODE });
  const answers = await Promise.all(
    ["Ada", "Bob"].map((name) => call(port, "POST /api/setup", { body: { ...SETUP, name } })),
  );
  expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  const database = openDatabase(dataDir);
  onTestFinished(() => void database.close());
  expect(database.prepare("SELECT count(*) AS n FROM users").get()).toEqual({ n: 1 });
});

test("a damaged or disabled administrator does not open the setup again", async () => {
  const { port, database } = await startWithUsers({ setupCode: CODE });
  for (const change of ["'$.disabled', json('true')", "'$.role', 'king'", "'$.role', null"]) {
    database.exec(`UPDATE users SET data = json_set(data, ${change}) WHERE id = 'admin'`);
    const answer = await call(port, "POST /api/setup", { body: SETUP });
    expect(answer).toMatchObject(failure(409, "setup_done"));
  }
});

test("without a setup code nobody can be created, and the log says what to do", async () => {
  const lines: string[] = [];
  const spy = vi
    .spyOn(process.stdout, "write")
    .mockImplementation((text) => lines.push(String(text)) > 0);
  onTestFinished(() => spy.mockRestore());
  const { port } = await start();
  expect(lines.join("")).toContain("LUCERNA_SETUP_CODE");
  expect(json(await call(port, "GET /api/setup"))).toEqual({ needed: true, configured: false });
  for (const code of ["", "undefined", CODE]) {
    const answer = await call(port, "POST /api/setup", { body: { ...SETUP, code } });
    expect(answer).toMatchObject(failure(403, "setup_not_configured"));
  }
});

test("the attempts on the setup code are limited, and nothing secret is logged", async () => {
  stopClock();
  const lines: string[] = [];
  const keep = (text: string | Uint8Array) => lines.push(String(text)) > 0;
  const spies = [process.stdout, process.stderr].map((stream) =>
    vi.spyOn(stream, "write").mockImplementation(keep),
  );
  onTestFinished(() => spies.forEach((spy) => spy.mockRestore()));
  const { port } = await start({ setupCode: CODE });
  const attempt = (code: string) => call(port, "POST /api/setup", { body: { ...SETUP, code } });
  for (let i = 0; i < 10; i++) expect((await attempt("wrong")).status).toBe(403);
  const refused = await attempt(CODE);
  expect(refused.status).toBe(429);
  expect(errorResponseSchema.parse(json(refused)).error.code).toBe("too_many_attempts");
  expect(Number(refused.headers["retry-after"])).toBeGreaterThan(50);

  expect(lines.length).toBeGreaterThan(0);
  expect(lines.join("")).not.toContain(CODE);
  expect(lines.join("")).not.toContain("Ada");
  expect(lines.join("")).not.toContain(PASSWORD);
});

// Login

const login = (port: number, name: string, password = PASSWORD, options: Options = {}) =>
  call(port, "POST /api/login", { body: { name, password }, ...options });

test("login gives a new session, kept after a restart and stored only as a hash", async () => {
  const first = await startWithUsers();
  const answer = await login(first.port, " GM ");
  expect(answer.status).toBe(200);
  expect(json(answer)).toEqual({ user: { id: "gm", name: "gm", role: "gm", disabled: false } });
  const [session] = answer.headers["set-cookie"] as string[];
  expect(session).toMatch(
    /^lucerna_session=[\w-]{43}; Path=\/; Max-Age=2592000; HttpOnly; SameSite=Strict$/,
  );
  const token = /=([\w-]+)/.exec(session ?? "")?.[1] ?? "";
  const stored = first.database.prepare("SELECT * FROM logins").all();
  expect(stored).toHaveLength(4);
  expect(JSON.stringify(stored)).not.toContain(token);

  await first.close();
  const second = await start({ dataDir: first.dataDir });
  expect(await isSignedIn(second.port, answer.cookie)).toBe(true);
});

test("a user keeps a fixed number of sessions, and the oldest ends with its socket", async () => {
  const { port, database, gm, admin } = await startWithUsers();
  const [second] = Array.from(
    { length: MAX_LOGINS - 1 },
    () => `lucerna_session=${createLogin(database, "gm")}`,
  );
  const { closed } = await openReady(port, { cookie: gm });
  const { cookie } = await login(port, "gm");
  expect(await closed).toBe(SESSION_ENDED);
  expect(await isSignedIn(port, gm)).toBe(false);
  for (const kept of [second, cookie, admin]) expect(await isSignedIn(port, kept!)).toBe(true);
  const count = database.prepare("SELECT count(*) AS n FROM logins WHERE user_id = 'gm'").get();
  expect(count).toEqual({ n: MAX_LOGINS });
});

test("login replaces the session that the browser had", async () => {
  const { port, gm } = await startWithUsers();
  const { socket, closed } = await openReady(port, { cookie: gm });
  const answer = await login(port, "player", PASSWORD, { cookie: gm });
  expect(await closed).toBe(SESSION_ENDED);
  expect(socket.readyState).toBe(socket.CLOSED);
  expect(await isSignedIn(port, gm)).toBe(false);
  expect(await isSignedIn(port, answer.cookie)).toBe(true);
});

test("a wrong name, a wrong password and a disabled account have the same answer", async () => {
  const { port, database } = await startWithUsers();
  updateUser(database, "player", (user) => ({ ...user, disabled: true }));
  const answers = [
    await login(port, "nobody"),
    await login(port, "gm", "wrong"),
    await login(port, "player"),
  ];
  for (const answer of answers) {
    expect(answer).toMatchObject(failure(401, "wrong_credentials"));
    const { date, ...headers } = answer.headers;
    const { date: otherDate, ...others } = answers[0]!.headers;
    expect([typeof date, headers]).toEqual([typeof otherDate, others]);
  }
});

test("an account disabled while its password is being checked cannot sign in", async () => {
  const { port, admin, database } = await startWithUsers();
  const before = database.prepare("SELECT * FROM logins WHERE user_id = 'gm'").all();
  expect(before).toHaveLength(1);
  const attempt = login(port, "gm");
  await call(port, "PATCH /api/users/gm", { cookie: admin, body: { disabled: true } });
  expect(await attempt).toMatchObject(failure(401, "wrong_credentials"));
  expect(database.prepare("SELECT * FROM logins WHERE user_id = 'gm'").all()).toEqual([]);
});

/** Gives the user a hash with half of the costs of today. */
function setOldHash(database: Database, id: string): string {
  const key = scryptSync(PASSWORD, "salt of the test", 32, { N: 2 ** 14, r: 8, p: 3, maxmem: 2 ** 26 }); // prettier-ignore
  const old = `$scrypt$ln=14,r=8,p=3$c2FsdCBvZiB0aGUgdGVzdA$${key.toString("base64url")}`;
  updateUser(database, id, (user) => ({ ...user, passwordHash: old }));
  return old;
}

test("simultaneous logins on a hash with old costs all succeed, and replace it once", async () => {
  const { port, database } = await startWithUsers();
  setOldHash(database, "gm");
  vi.mocked(hashPassword).mockClear();
  const answers = await Promise.all(Array.from({ length: 8 }, () => login(port, "gm")));
  expect(answers.map(({ status }) => status)).toEqual(Array(8).fill(200));
  const hash = () => readUser(database, "gm")?.passwordHash;
  await vi.waitFor(() => expect(hash()).toMatch(/^\$scrypt\$ln=15,/), 10_000);
  expect(hashPassword).toHaveBeenCalledOnce();
  for (const { cookie } of answers) expect(await isSignedIn(port, cookie)).toBe(true);
  expect((await login(port, "gm")).status).toBe(200);
  expect((await login(port, "gm", "wrong")).status).toBe(401);
}, 20_000);

test("a login does not fail when there is no place to replace its hash", async () => {
  const { port, database } = await startWithUsers();
  const old = setOldHash(database, "gm");
  vi.mocked(hashPassword).mockRejectedValueOnce(new BusyError());
  const answer = await login(port, "gm");
  expect(answer.status).toBe(200);
  expect(await isSignedIn(port, answer.cookie)).toBe(true);
  expect(readUser(database, "gm")?.passwordHash).toBe(old);
  // The next one tries again.
  await login(port, "gm");
  const hash = () => readUser(database, "gm")?.passwordHash;
  await vi.waitFor(() => expect(hash()).toMatch(/^\$scrypt\$ln=15,/), 10_000);
}, 20_000);

test.each(["never", "before, by a login"])(
  "a password changed while the old one is being checked does not let it in, with a hash renewed %s",
  async (when) => {
    const { port, database } = await startWithUsers();
    const old = setOldHash(database, "gm");
    const setHash = (hash: string) =>
      void updateUser(database, "gm", (user) => ({ ...user, passwordHash: hash }));
    if (when !== "never") {
      await login(port, "gm");
      await vi.waitFor(() => expect(readUser(database, "gm")?.passwordHash).not.toBe(old), 10_000);
      setHash(old);
    }
    const actual =
      await vi.importActual<typeof import("../src/passwords.ts")>("../src/passwords.ts");
    vi.mocked(verifyPassword).mockImplementationOnce(async (...all) => {
      const isRight = await actual.verifyPassword(...all);
      expect(isRight).toBe(true);
      setHash(passwordHash.replace(/.{5}$/, "AAAAA"));
      return isRight;
    });
    expect(await login(port, "gm")).toMatchObject(failure(401, "wrong_credentials"));
  },
  20_000,
);

test("who tries from one address is stopped, and the owner of the name is not", async () => {
  stopClock();
  const { port } = await startWithUsers({ trustedProxies: ["127.0.0.1"] });
  const from = (address: string) => ({ headers: { "X-Forwarded-For": address } });
  const attempts = await Promise.all(
    Array.from({ length: 15 }, () => login(port, "gm", "wrong", from("1.1.1.1"))),
  );
  expect(attempts.filter(({ status }) => status === 401)).toHaveLength(10);
  expect(attempts.filter(({ status }) => status === 429)).toHaveLength(5);
  // Another name does not help, nor the right password.
  expect((await login(port, "player", PASSWORD, from("1.1.1.1"))).status).toBe(429);
  expect((await login(port, "gm", PASSWORD, from("2.2.2.2"))).status).toBe(200);
}, 20_000);

test("attempts from many addresses are limited by name, except for a browser already known", async () => {
  stopClock();
  const { port } = await startWithUsers({ trustedProxies: ["127.0.0.1"] });
  const attempt = (name: string, address: string, options: Options & { password?: string } = {}) =>
    login(port, name, options.password ?? "wrong", {
      ...options,
      headers: { "X-Forwarded-For": address },
    });
  const known = (await attempt("gm", "9.9.9.9", { password: PASSWORD })).cookie;
  // Logging out keeps the cookie of the browser.
  const device = known.split("; ").find((part) => part.startsWith("lucerna_device="));

  for (const name of ["gm", "nobody"]) {
    for (let network = 0; network < 3; network++) {
      const answers = await Promise.all(
        Array.from({ length: 10 }, () => attempt(name, `3.3.${name.length}.${network}`)),
      );
      expect(answers.every(({ status }) => status === 401)).toBe(true);
    }
    // The same for a name that does not exist.
    expect((await attempt(name, "4.4.4.4")).status).toBe(429);
  }
  const strange = await attempt("gm", "4.4.4.5", { password: PASSWORD });
  expect(strange.status).toBe(429);
  const other = await attempt("gm", "4.4.4.5", {
    password: PASSWORD,
    cookie: `${device}x`,
  });
  expect(other.status).toBe(429);
  const own = await attempt("gm", "4.4.4.5", { password: PASSWORD, cookie: device });
  expect(own.status).toBe(200);
}, 60_000);

test.each(["their own", "an administrator's"])(
  "after a new password, by %s hand, a browser known before has no attempts of its own",
  async (whose) => {
    stopClock();
    const { port, admin } = await startWithUsers();
    const { cookie } = await login(port, "gm");
    const device = cookie.split("; ").find((part) => part.startsWith("lucerna_device="));
    // The same browser keeps its cookie.
    expect((await login(port, "gm", PASSWORD, { cookie: device })).cookie).toContain(device);
    const changed = await (whose === "their own"
      ? call(port, "PUT /api/me/password", {
          cookie,
          body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
        })
      : call(port, "PUT /api/users/gm/password", {
          cookie: admin,
          body: { password: NEW_PASSWORD },
        }));
    expect([200, 204]).toContain(changed.status);

    const attempt = (own?: string) => login(port, "gm", "wrong", { cookie: own });
    for (let i = 0; i < 10; i++) expect((await attempt()).status).toBe(401);
    expect((await attempt(device)).status).toBe(429);
    if (whose === "their own") {
      expect(changed.cookie).not.toContain(device);
      expect((await attempt(changed.cookie)).status).toBe(401);
    }
  },
  30_000,
);

// Sessions

test("a session expires, and its socket with it", async () => {
  const { port, database, gm, admin } = await startWithUsers({ limits: { heartbeatMs: 50 } });
  const token = gm.split("=")[1] ?? "";
  const rest = (findLogin(database, token)?.expiresAt ?? 0) - Date.now();
  expect(Math.abs(rest - LOGIN_DURATION_MS)).toBeLessThan(60_000);

  database.prepare("UPDATE logins SET expires_at = ? WHERE user_id = 'gm'").run(Date.now() + 400);
  const { closed } = await openReady(port, { cookie: gm });
  const other = await openReady(port, { cookie: admin });
  expect(await closed).toBe(SESSION_ENDED);
  expect(await isSignedIn(port, gm)).toBe(false);
  await expect(openSocket(port, { cookie: gm })).rejects.toThrow("401");
  expect(other.socket.readyState).toBe(other.socket.OPEN);

  createLogin(database, "player");
  expect(database.prepare("SELECT * FROM logins WHERE user_id = 'gm'").all()).toEqual([]);
});

test.each(["", "lucerna_session=", "lucerna_session=wrong", "other=1"])(
  "the cookie %j is not a session",
  async (cookie) => {
    const { port } = await startWithUsers();
    expect(await isSignedIn(port, cookie)).toBe(false);
    await expect(openSocket(port, { cookie })).rejects.toThrow("401");
  },
);

test("the hash in the database is not a session", async () => {
  const { port, database } = await startWithUsers();
  const row = database.prepare<[], { hash: string }>("SELECT token_hash AS hash FROM logins").get();
  expect(await isSignedIn(port, `lucerna_session=${row?.hash}`)).toBe(false);
});

test("logout ends one session, logout everywhere all those of the user", async () => {
  const { port, database, gm, admin } = await startWithUsers();
  const more = [1, 2].map(() => `lucerna_session=${createLogin(database, "gm")}`);
  const sockets = await Promise.all(
    [gm, ...more, admin].map((cookie) => openReady(port, { cookie })),
  );

  const answer = await call(port, "POST /api/logout", { cookie: gm });
  expect(answer.status).toBe(204);
  expect(answer.headers["set-cookie"]).toEqual([
    "lucerna_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict",
  ]);
  expect(await sockets[0]!.closed).toBe(SESSION_ENDED);
  expect(await isSignedIn(port, gm)).toBe(false);
  expect(await isSignedIn(port, more[0]!)).toBe(true);
  expect(sockets[1]!.socket.readyState).toBe(1);

  await call(port, "POST /api/logout-everywhere", { cookie: more[0] });
  for (const { closed } of sockets.slice(1, 3)) expect(await closed).toBe(SESSION_ENDED);
  for (const cookie of more) expect(await isSignedIn(port, cookie)).toBe(false);
  expect(await isSignedIn(port, admin)).toBe(true);
  expect(sockets[3]!.socket.readyState).toBe(1);
});

test.each([
  ["disabling", "PATCH /api/users/gm", { disabled: true }, 200],
  ["a new role", "PATCH /api/users/gm", { role: "player" }, 200],
  ["a new password", "PUT /api/users/gm/password", { password: NEW_PASSWORD }, 204],
])("%s ends the sessions and the sockets of that user only", async (_, route, body, status) => {
  const { port, database, gm, admin } = await startWithUsers();
  const second = `lucerna_session=${createLogin(database, "gm")}`;
  const own = [await openReady(port, { cookie: gm }), await openReady(port, { cookie: second })];
  const other = await openReady(port, { cookie: admin });
  expect((await call(port, route, { cookie: admin, body })).status).toBe(status);
  for (const { closed } of own) expect(await closed).toBe(SESSION_ENDED);
  for (const cookie of [gm, second]) {
    expect(await isSignedIn(port, cookie)).toBe(false);
    await expect(openSocket(port, { cookie })).rejects.toThrow("401");
  }
  expect(other.socket.readyState).toBe(other.socket.OPEN);
  expect(await isSignedIn(port, admin)).toBe(true);
});

test("a socket that ended is not answered, even if it goes on sending", async () => {
  const { port, gm } = await startWithUsers();
  const campaignId = idOf(await call(port, "POST /api/campaigns", { cookie: gm, body: { name: "A" } })); // prettier-ignore
  const { socket, next, closed, received } = await openReady(port, { cookie: gm });
  socket.send(JSON.stringify({ type: "open_table", campaignId }));
  expect(await next()).toMatchObject({ type: "state", revision: 0 });
  const ended = call(port, "POST /api/logout", { cookie: gm });
  const timer = setInterval(() => socket.readyState === 1 && socket.send("x"), 1);
  await ended;
  const before = received.length;
  expect(await closed).toBe(SESSION_ENDED);
  clearInterval(timer);
  await wait(50);
  expect(received.length - before).toBeLessThan(5);
});

test("a change that changes nothing keeps the sessions, and enabling does not bring them back", async () => {
  const { port, gm, admin } = await startWithUsers();
  const change = (body: object) => call(port, "PATCH /api/users/gm", { cookie: admin, body });
  for (const body of [{}, { role: "gm" }, { disabled: false }]) {
    expect((await change(body)).status).toBe(200);
    expect(await isSignedIn(port, gm)).toBe(true);
  }
  await change({ disabled: true });
  expect((await login(port, "gm")).status).toBe(401);
  await change({ disabled: false });
  expect(await isSignedIn(port, gm)).toBe(false);
  expect((await login(port, "gm")).status).toBe(200);
});

// Own account

test("users change their own language and password", async () => {
  const { port, database, gm } = await startWithUsers();
  const other = `lucerna_session=${createLogin(database, "gm")}`;
  const { closed } = await openReady(port, { cookie: gm });
  const language = (value: string | null) =>
    call(port, "PATCH /api/me", { cookie: gm, body: { language: value } });
  expect(json(await language("it"))).toMatchObject({ user: { id: "gm", language: "it" } });
  expect(json(await language(null))).not.toHaveProperty("user.language");
  expect((await language("fr")).status).toBe(400);

  const change = (currentPassword: string, newPassword: string) =>
    call(port, "PUT /api/me/password", { cookie: gm, body: { currentPassword, newPassword } });
  expect(await change("wrong", NEW_PASSWORD)).toMatchObject(failure(403, "wrong_password"));
  expect(await change(PASSWORD, "short")).toMatchObject({ status: 400 });
  expect(await isSignedIn(port, gm)).toBe(true);

  const answer = await change(PASSWORD, NEW_PASSWORD);
  expect(answer.status).toBe(200);
  expect(await closed).toBe(SESSION_ENDED);
  expect(await isSignedIn(port, gm)).toBe(false);
  expect(await isSignedIn(port, other)).toBe(false);
  expect(await isSignedIn(port, answer.cookie)).toBe(true);
  expect((await login(port, "gm", PASSWORD)).status).toBe(401);
  expect((await login(port, "gm", NEW_PASSWORD)).status).toBe(200);
});

test("the attempts on one's own password are limited too", async () => {
  stopClock();
  const { port, gm } = await startWithUsers();
  const body = { currentPassword: "wrong", newPassword: NEW_PASSWORD };
  const attempts = await Promise.all(
    Array.from({ length: 11 }, () => call(port, "PUT /api/me/password", { cookie: gm, body })),
  );
  expect(attempts.map(({ status }) => status).sort()).toEqual([
    ...Array<number>(10).fill(403),
    429,
  ]);
}, 20_000);

// Users

test("an administrator creates users, who can sign in", async () => {
  const { port, admin } = await startWithUsers();
  const create = (body: object) => call(port, "POST /api/users", { cookie: admin, body });
  const answer = await create({ name: "Zoë", password: PASSWORD, role: "gm" });
  expect(answer.status).toBe(201);
  expect(userResponseSchema.parse(json(answer)).user).toMatchObject({ name: "Zoë", role: "gm" });
  const taken = await create({ name: "ZOË", password: PASSWORD, role: "gm" });
  expect(taken).toMatchObject(failure(409, "name_taken"));
  expect((await login(port, "zoe\u0308")).status).toBe(200);

  const list = await call(port, "GET /api/users", { cookie: admin });
  const { users, unreadable } = usersResponseSchema.parse(json(list));
  expect(users.map(({ name }) => name)).toEqual(["admin", "gm", "player", "Zoë"]);
  expect(unreadable).toEqual([]);
  expect(list.text).not.toContain("scrypt");
});

test("a user that does not exist is not found", async () => {
  const { port, admin } = await startWithUsers();
  const expected = failure(404, "not_found", { of: "user", id: "missing" });
  for (const [route, body] of [
    ["PATCH /api/users/missing", { disabled: true }],
    ["PUT /api/users/missing/password", { password: PASSWORD }],
  ] as const) {
    expect(await call(port, route, { cookie: admin, body })).toMatchObject(expected);
  }
});

test("the last active administrator stays", async () => {
  const { port, database, admin, add } = await startWithUsers();
  const change = (id: string, body: object) =>
    call(port, `PATCH /api/users/${id}`, { cookie: admin, body });
  const refused = failure(409, "last_administrator");
  expect(await change("admin", { disabled: true })).toMatchObject(refused);
  expect(await change("admin", { role: "gm" })).toMatchObject(refused);
  expect(await change("admin", { role: "administrator", disabled: false })).toMatchObject({
    status: 200,
  });

  add("second", "administrator");
  updateUser(database, "second", (user) => ({ ...user, disabled: true }));
  expect(await change("admin", { role: "gm" })).toMatchObject(refused);
  await change("second", { disabled: false });
  expect((await change("admin", { role: "gm" })).status).toBe(200);
  expect(await isSignedIn(port, admin)).toBe(false);
});

test("an administrator removed while a password is being hashed creates nobody", async () => {
  const { port, database, admin, add } = await startWithUsers();
  const second = add("second", "administrator");
  const body = { name: "late", password: PASSWORD, role: "administrator" };
  const attempt = call(port, "POST /api/users", { cookie: second, body });
  await call(port, "PATCH /api/users/second", { cookie: admin, body: { role: "gm" } });
  expect((await attempt).status).toBe(401);
  expect(database.prepare("SELECT * FROM users WHERE name_key = 'late'").all()).toEqual([]);
});

// Campaigns

describe("campaigns", () => {
  const create = (port: number, cookie: string, body: object) =>
    call(port, "POST /api/campaigns", { cookie, body });
  const list = async (port: number, cookie: string) =>
    campaignsResponseSchema.parse(json(await call(port, "GET /api/campaigns", { cookie })));

  test("a GM creates, lists, renames and deletes their own", async () => {
    const { port, gm } = await startWithUsers();
    const answer = await create(port, gm, { name: " The mill " });
    expect(answer.status).toBe(201);
    const id = idOf(answer);
    expect(json(answer)).toEqual({ campaign: { id, name: "The mill", distanceUnit: "feet" } });
    await call(port, "PATCH /api/me", { cookie: gm, body: { language: "it" } });
    expect(json(await create(port, gm, { name: "B" }))).toMatchObject({
      campaign: { distanceUnit: "metres" },
    });

    const renamed = await call(port, `PATCH /api/campaigns/${id}`, {
      cookie: gm,
      body: { name: "The old mill" },
    });
    expect(json(renamed)).toMatchObject({ campaign: { id, name: "The old mill" } });
    for (const body of [{ distanceUnit: "metres" }, {}]) {
      const changed = await call(port, `PATCH /api/campaigns/${id}`, { cookie: gm, body });
      const campaign = { id, name: "The old mill", distanceUnit: "metres" };
      expect(json(changed)).toEqual({ campaign });
    }
    for (const body of [{ distanceUnit: "miles" }, { name: " " }, { ownerId: "admin" }]) {
      const refused = await call(port, `PATCH /api/campaigns/${id}`, { cookie: gm, body });
      expect(refused.status).toBe(400);
    }
    expect((await list(port, gm)).campaigns.map(({ name }) => name)).toEqual(["The old mill", "B"]);
    expect((await call(port, `DELETE /api/campaigns/${id}`, { cookie: gm })).status).toBe(204);
    expect((await list(port, gm)).campaigns.map(({ name }) => name)).toEqual(["B"]);
  });

  test.each([
    ["an administrator", "the GM", "admin", "gm"],
    ["a GM", "the administrator", "gm", "admin"],
    ["a GM", "another GM", "gm", "second"],
  ] as const)("%s cannot tell a campaign of %s from a missing one", async (_a, _b, who, owner) => {
    const server = await startWithUsers();
    const { port } = server;
    const cookies = { ...server, second: server.add("second", "gm") };
    const id = idOf(await create(port, cookies[owner], { name: "Secret" }));
    const routes: [string, string][] = [
      ["PATCH", ""],
      ["GET", "/players-link"],
      ["POST", "/players-link"],
      ["DELETE", "/players-link"],
      ["DELETE", ""],
    ];
    for (const [method, rest] of routes) {
      const ask = (target: string) =>
        call(port, `${method} /api/campaigns/${target}${rest}`, {
          cookie: cookies[who],
          body: { name: "Mine" },
        });
      const foreign = await ask(id);
      const missing = await ask("missing");
      expect(foreign).toMatchObject(failure(404, "not_found", { of: "campaign", id }));
      expect(foreign.text.replace(id, "missing")).toBe(missing.text);
      expect(foreign.status).toBe(missing.status);
    }
    expect((await list(port, cookies[who])).campaigns).toEqual([]);
    expect((await list(port, cookies[owner])).campaigns).toMatchObject([{ id, name: "Secret" }]);
  });
});

// Requests that are not valid

test("bodies that are not valid have an error for each problem", async () => {
  const { port, admin } = await startWithUsers();
  const create = (body: unknown) => call(port, "POST /api/users", { cookie: admin, body });
  const answer = await create({ name: " ", password: "short", role: "king", extra: 1 });
  expect(answer.status).toBe(400);
  const { error } = errorResponseSchema.parse(json(answer));
  expect(error).toMatchObject({ code: "invalid_message" });
  for (const code of ["blank_text", "out_of_range", "invalid_value", "unknown_key"]) {
    expect(answer.text).toContain(code);
  }
  for (const body of ["", "{not json", "null", "[]", '"text"', "1"]) {
    expect(await create(body)).toMatchObject({ status: 400 });
  }
});

test("a body too large is refused, whatever the client says about its size", async () => {
  const { port, gm } = await startWithUsers();
  const body = { name: "x".repeat(17_000) };
  const refused = failure(413, "request_too_large");
  for (const headers of [{}, { "Transfer-Encoding": "chunked" }] as Record<string, string>[]) {
    const answer = await call(port, "POST /api/campaigns", { cookie: gm, body, headers });
    expect(answer).toMatchObject(refused);
    expect(answer.headers.connection).toBe("close");
  }
});

test("other paths and methods do not exist", async () => {
  const { port, admin } = await startWithUsers();
  const empty = { text: "" };
  for (const route of [
    "GET /api/",
    "GET /api/other",
    "GET /api/me/",
    "POST /api/campaigns/a/b",
    "PATCH /api/campaigns/a%2fb",
    `PATCH /api/campaigns/${"a".repeat(101)}`,
  ]) {
    expect(await call(port, route, { cookie: admin }), route).toMatchObject({
      status: 404,
      ...empty,
    });
  }
  const answer = await call(port, "DELETE /api/me", { cookie: admin });
  expect(answer).toMatchObject({ status: 405, headers: { allow: "GET, PATCH" }, ...empty });
});

test("a database that fails gives an answer, and the server goes on", async () => {
  const { port, database, gm, dataDir } = await startWithUsers();
  const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  onTestFinished(() => spy.mockRestore());
  breakLogins(database);
  expect(await call(port, "GET /api/me", { cookie: gm })).toMatchObject(
    failure(500, "internal_error"),
  );
  await expect(openSocket(port, { cookie: gm })).rejects.toThrow("500");
  expect((await call(port, "GET /api/setup")).status).toBe(200);
  expect(JSON.stringify(spy.mock.calls)).not.toContain(dataDir);
});

test("a full disk has its own status, without any path, and nothing is saved", async () => {
  const { port, database, gm, dataDir } = await startWithUsers();
  const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  onTestFinished(() => spy.mockRestore());
  await limitDisk(port, database);
  const create = () =>
    call(port, "POST /api/campaigns", { cookie: gm, body: { name: "x", distanceUnit: "feet" } });
  let count = 0;
  let answer = await create();
  while (answer.status === 201) {
    count++;
    answer = await create();
  }
  expect(answer).toMatchObject(failure(507, "disk_full"));
  expect(JSON.stringify(answer)).not.toContain(dataDir);
  const list = await call(port, "GET /api/campaigns", { cookie: gm });
  expect((JSON.parse(list.text) as { campaigns: unknown[] }).campaigns).toHaveLength(count);
});

/** No more pages for the database. The limit is of the connection of the server, and not in the file. */
async function limitDisk(port: number, database: Database, morePages = 0): Promise<void> {
  const prepare = vi.spyOn(Object.getPrototypeOf(database) as Database, "prepare");
  await call(port, "GET /api/setup");
  const connection = prepare.mock.contexts[0] as Database;
  prepare.mockRestore();
  const pages = Number(connection.pragma("page_count", { simple: true }));
  connection.pragma(`max_page_count = ${pages + morePages}`);
}

test.each(["logins", "devices"])(
  "a disk that fills up while it writes the %s leaves the accounts as they were",
  async (table) => {
    const dataDir = temporaryFolder();
    const database = openDatabase(dataDir);
    onTestFinished(() => void database.close());
    const { port } = await start({ dataDir, setupCode: CODE });
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    onTestFinished(() => spy.mockRestore());
    // There is room for everything until this write.
    const fill = () =>
      database.exec(`CREATE TABLE filler (data);
        CREATE TRIGGER fill BEFORE INSERT ON ${table}
        BEGIN INSERT INTO filler VALUES (zeroblob(1000000)); END`);
    const empty = () => database.exec("DROP TRIGGER fill; DROP TABLE filler");
    const stored = () =>
      ["users", "logins", "devices"].map((name) => database.prepare(`SELECT * FROM ${name}`).all());
    const full = failure(507, "disk_full");

    fill();
    await limitDisk(port, database, 20);
    expect(await call(port, "POST /api/setup", { body: SETUP })).toMatchObject(full);
    expect(stored()).toEqual([[], [], []]);
    empty();
    const { status, cookie } = await call(port, "POST /api/setup", { body: SETUP });
    expect(status).toBe(201);

    const socket = await openSocket(port, { cookie });
    const before = stored();
    fill();
    const body = { currentPassword: SETUP.password, newPassword: "another long password" };
    expect(await call(port, "PUT /api/me/password", { cookie, body })).toMatchObject(full);
    const login = { name: SETUP.name, password: SETUP.password };
    expect(await call(port, "POST /api/login", { cookie, body: login })).toMatchObject(full);
    expect(stored()).toEqual(before);
    await wait(50);
    expect(socket.socket.readyState).toBe(socket.socket.OPEN);

    empty();
    expect((await call(port, "PUT /api/me/password", { cookie, body })).status).toBe(200);
    expect(await socket.closed).toBe(SESSION_ENDED);
  },
);

const breakLogins = (database: Database) => database.exec("ALTER TABLE logins RENAME TO elsewhere");

// Behind a proxy

test("behind a trusted proxy with HTTPS the cookies are Secure and bound to the site", async () => {
  const { port } = await startWithUsers({ trustedProxies: ["127.0.0.0/8"] });
  const origin = `https://127.0.0.1:${port}`;
  const headers = { "X-Forwarded-Proto": "https", "X-Forwarded-For": "1.2.3.4" };
  const answer = await login(port, "gm", PASSWORD, { headers, origin });
  const cookies = answer.headers["set-cookie"] as string[];
  expect(cookies).toHaveLength(2);
  for (const cookie of cookies) {
    expect(cookie).toMatch(
      /^__Host-lucerna_\w+=[^;]+; Path=\/; .*HttpOnly; SameSite=Strict; Secure$/,
    );
  }
  const { cookie } = answer;
  expect((await call(port, "GET /api/me", { cookie, headers })).status).toBe(200);
  // Without HTTPS a page on the network could have set the cookie, or made the request.
  const plain = cookie.replaceAll("__Host-", "");
  expect((await call(port, "GET /api/me", { cookie: plain, headers })).status).toBe(401);
  const fromHttp = await call(port, "POST /api/logout-everywhere", { cookie, headers });
  expect(fromHttp).toMatchObject(failure(403, "wrong_origin"));
});

test("an unknown proxy is not believed", async () => {
  stopClock();
  const { port } = await startWithUsers({ trustedProxies: ["10.0.0.0/8"] });
  const attempt = (i: number) =>
    login(port, "nobody", "wrong", {
      headers: { "X-Forwarded-Proto": "https", "X-Forwarded-For": `1.2.3.${i}` },
    });
  const answer = await login(port, "gm", PASSWORD, { headers: { "X-Forwarded-Proto": "https" } });
  expect(answer.headers["set-cookie"]?.[0]).toMatch(/^lucerna_session=.*SameSite=Strict$/);
  const attempts = await Promise.all(Array.from({ length: 11 }, (_, i) => attempt(i)));
  expect(attempts.filter(({ status }) => status === 429)).toHaveLength(1);
}, 20_000);

test("with a list of origins, only those can change something", async () => {
  const { port } = await startWithUsers({ allowedOrigins: ["https://table.example.com"] });
  const answer = await login(port, "gm", PASSWORD, { origin: "https://table.example.com" });
  expect(answer.status).toBe(200);
  expect(await login(port, "gm")).toMatchObject(failure(403, "wrong_origin"));
});
