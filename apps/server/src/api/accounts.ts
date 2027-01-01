import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  changeOwnAccountRequestSchema,
  changeOwnPasswordRequestSchema,
  loginRequestSchema,
  roleSchema,
  setupRequestSchema,
  toPublicUser,
  type SetupStatus,
  type User,
  type UserResponse,
} from "@lucerna/schema";
import { networkOf } from "../client.ts";
import { createLimiter, type Limiter } from "../limiter.ts";
import { hashPassword, needsNewHash, verifyPassword } from "../passwords.ts";
import {
  createFirstAdministrator,
  createLogin,
  endLogin,
  endLoginsOf,
  findLogin,
  findUserByName,
  hasAdministrator,
  nameKey,
  readServerKey,
  readUser,
  updateUser,
} from "../storage/index.ts";
import {
  deviceCookie,
  noSessionCookie,
  readDevice,
  readSessionToken,
  sessionCookie,
} from "./cookies.ts";
import { Problem, problem, type ApiOptions, type Exchange, type Route } from "./route.ts";

const MINUTE = 60_000;

/** Every role. */
const SIGNED_IN = roleSchema.options;

/** First start, sign in and out, and what users do with their own account. */
export function accountRoutes(options: ApiOptions): Route[] {
  const { database, setupCode, endSockets } = options;
  const serverKey = readServerKey(database);

  // One address alone cannot use up the attempts of a name: it has fewer, and gets them back slower.
  const perNetwork = createLimiter({ burst: 10, everyMs: MINUTE });
  const perName = createLimiter({ burst: 30, everyMs: 10_000 });
  // Instead of the two above, for a browser that already signed in with that name.
  const perDevice = createLimiter({ burst: 10, everyMs: MINUTE });
  const perSetup = createLimiter({ burst: 10, everyMs: MINUTE });
  const perOwnPassword = createLimiter({ burst: 10, everyMs: MINUTE });

  const userAnswer = (user: User): UserResponse => ({ user: toPublicUser(user) });

  /** A new session, in place of the one that the browser had. */
  const signIn = ({ request, client }: Exchange, userId: string): string[] => {
    const token = readSessionToken(request, client.secure);
    const old = token === undefined ? undefined : findLogin(database, token);
    const next = database.transaction(() => {
      if (old) endLogin(database, old.id);
      return createLogin(database, userId);
    })();
    if (old) endSockets([old.id]);
    return [sessionCookie(next, client.secure), deviceCookie(userId, serverKey, client.secure)];
  };

  return [
    {
      method: "GET",
      path: "/api/setup",
      access: "anyone",
      run() {
        const body: SetupStatus = {
          needed: !hasAdministrator(database),
          configured: setupCode !== undefined,
        };
        return { status: 200, body };
      },
    },
    {
      method: "POST",
      path: "/api/setup",
      access: "anyone",
      async run(exchange) {
        const { code, name, password, language } = exchange.body(setupRequestSchema);
        if (hasAdministrator(database)) throw problem("setup_done");
        if (setupCode === undefined) throw problem("setup_not_configured");
        take([[perSetup, networkOf(exchange.client.address)]]);
        if (!isSameText(code, setupCode)) throw problem("wrong_setup_code");

        const passwordHash = await hashPassword(password, "known");
        // Checks again, as another request may have been faster.
        const user = createFirstAdministrator(database, {
          id: randomUUID(),
          name,
          passwordHash,
          language,
        });
        if (!user) throw problem("setup_done");
        return { status: 201, body: userAnswer(user), cookies: signIn(exchange, user.id) };
      },
    },
    {
      method: "POST",
      path: "/api/login",
      access: "anyone",
      async run(exchange) {
        const { name, password } = exchange.body(loginRequestSchema);
        const { request, client } = exchange;
        const found = findUserByName(database, name);
        const device = found && readDevice(request, found.id, serverKey, client.secure);
        const giveBack = take(
          device === undefined
            ? [
                [perNetwork, networkOf(client.address)],
                [perName, nameKey(name)],
              ]
            : [[perDevice, device]],
        );

        const queue = device === undefined ? "stranger" : "known";
        let isRight: boolean;
        try {
          isRight = await verifyPassword(password, found?.passwordHash, queue);
        } catch (error) {
          giveBack();
          throw error;
        }
        // The password may have changed, or the account may have been disabled, in the meantime.
        const user = found && readUser(database, found.id);
        if (!isRight || !user || user.disabled || user.passwordHash !== found.passwordHash) {
          throw problem("wrong_credentials");
        }
        giveBack();
        const cookies = signIn(exchange, user.id);
        if (needsNewHash(user.passwordHash)) {
          const passwordHash = await hashPassword(password, "known");
          updateUser(database, user.id, (current) =>
            current.passwordHash === user.passwordHash ? { ...current, passwordHash } : current,
          );
        }
        return { status: 200, body: userAnswer(user), cookies };
      },
    },
    {
      method: "POST",
      path: "/api/logout",
      access: "anyone",
      run({ request, client }) {
        const token = readSessionToken(request, client.secure);
        const login = token === undefined ? undefined : findLogin(database, token);
        if (login) {
          endLogin(database, login.id);
          endSockets([login.id]);
        }
        return { status: 204, cookies: [noSessionCookie(client.secure)] };
      },
    },
    {
      method: "POST",
      path: "/api/logout-everywhere",
      access: SIGNED_IN,
      run({ client, caller }) {
        endSockets(endLoginsOf(database, caller().user.id));
        return { status: 204, cookies: [noSessionCookie(client.secure)] };
      },
    },
    {
      method: "GET",
      path: "/api/me",
      access: SIGNED_IN,
      run: ({ caller }) => ({ status: 200, body: userAnswer(caller().user) }),
    },
    {
      method: "PATCH",
      path: "/api/me",
      access: SIGNED_IN,
      run({ body, caller }) {
        const { language } = body(changeOwnAccountRequestSchema);
        const user = updateUser(database, caller().user.id, (current) => ({
          ...current,
          language: language ?? undefined,
        }));
        return { status: 200, body: userAnswer(user) };
      },
    },
    {
      method: "PUT",
      path: "/api/me/password",
      access: SIGNED_IN,
      async run(exchange) {
        const { currentPassword, newPassword } = exchange.body(changeOwnPasswordRequestSchema);
        const { user } = exchange.caller();
        const giveBack = take([[perOwnPassword, user.id]]);
        if (!(await verifyPassword(currentPassword, user.passwordHash, "known"))) {
          throw problem("wrong_password");
        }
        giveBack();
        const passwordHash = await hashPassword(newPassword, "known");
        // If the password changed in the meantime, this session has ended.
        exchange.caller();
        const ended = database
          .transaction(() => {
            updateUser(database, user.id, (current) => ({ ...current, passwordHash }));
            return endLoginsOf(database, user.id);
          })
          .immediate();
        endSockets(ended);
        return { status: 200, body: userAnswer(user), cookies: signIn(exchange, user.id) };
      },
    },
  ];
}

/** Counts an attempt in every limiter, or fails. The result takes it back. */
function take(places: [Limiter, string][]): () => void {
  for (const [limiter, key] of places) {
    const seconds = limiter.take(key);
    if (seconds > 0) throw new Problem({ code: "too_many_attempts", params: { seconds } });
  }
  return () => {
    for (const [limiter, key] of places) limiter.giveBack(key);
  };
}

/** In a time that does not depend on where the texts differ, nor on their length. */
function isSameText(one: string, other: string): boolean {
  const digest = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(digest(one), digest(other));
}
