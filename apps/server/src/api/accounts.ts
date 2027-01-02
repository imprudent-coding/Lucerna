import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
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
import { log } from "../log.ts";
import { BusyError, hashPassword, needsNewHash, verifyPassword } from "../passwords.ts";
import {
  createFirstAdministrator,
  createLogin,
  endExcessLogins,
  endLogin,
  endLoginsOf,
  findLogin,
  findUserByName,
  hasAdministrator,
  isDeviceOf,
  nameKey,
  readUser,
  rememberDevice,
  setPassword,
  updateUser,
} from "../storage/index.ts";
import {
  deviceCookie,
  noSessionCookie,
  readDeviceToken,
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

  // One address alone cannot use up the attempts of a name: it has fewer, and gets them back slower.
  const perNetwork = createLimiter({ burst: 10, everyMs: MINUTE });
  const perName = createLimiter({ burst: 30, everyMs: 10_000 });
  // Instead of the two above, for a browser that already signed in with that name.
  const perDevice = createLimiter({ burst: 10, everyMs: MINUTE });
  const perSetup = createLimiter({ burst: 10, everyMs: MINUTE });
  const perOwnPassword = createLimiter({ burst: 10, everyMs: MINUTE });

  const userAnswer = (user: User): UserResponse => ({ user: toPublicUser(user) });

  /** The token of a browser that already signed in with this account. */
  const deviceOf = (request: IncomingMessage, secure: boolean, userId: string) => {
    const token = readDeviceToken(request, secure);
    return token !== undefined && isDeviceOf(database, userId, token) ? token : undefined;
  };

  /**
   * A new session, in place of the one that the browser had. Call it in the same transaction as what comes before
   * it, so that an error means that nothing was saved. The sockets of `ended` are to be closed after that.
   */
  const signIn = ({ request, client }: Exchange, userId: string) => {
    const token = readSessionToken(request, client.secure);
    const old = token === undefined ? undefined : findLogin(database, token);
    if (old) endLogin(database, old.id);
    const next = createLogin(database, userId);
    const device = rememberDevice(database, userId, deviceOf(request, client.secure, userId));
    const ended = endExcessLogins(database, userId);
    return {
      cookies: [sessionCookie(next, client.secure), deviceCookie(device, client.secure)],
      ended: old ? [old.id, ...ended] : ended,
    };
  };

  /** The new hash of each password whose hash had old costs. Its old one is still right for who read it. */
  const renewed = new Map<string, { from: string; to: string }>();
  const renewing = new Set<string>();

  const isSamePassword = (before: User, now: User): boolean => {
    if (now.passwordHash === before.passwordHash) return true;
    const change = renewed.get(now.id);
    return change?.from === before.passwordHash && change.to === now.passwordHash;
  };

  /** The login does not wait for this, and does not depend on it. The next one tries again. */
  const renewHash = async ({ id, passwordHash: from }: User, password: string): Promise<void> => {
    if (renewing.has(id)) return;
    renewing.add(id);
    try {
      const to = await hashPassword(password, "known");
      const user = updateUser(database, id, (current) =>
        current.passwordHash === from ? { ...current, passwordHash: to } : current,
      );
      if (user.passwordHash === to) renewed.set(id, { from, to });
    } catch (error) {
      if (!(error instanceof BusyError)) {
        log.warn("A password hash with old costs was not replaced", { cause: String(error) });
      }
    } finally {
      renewing.delete(id);
    }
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
        const { user, cookies, ended } = database
          .transaction(() => {
            const input = { id: randomUUID(), name, passwordHash, language };
            const user = createFirstAdministrator(database, input);
            if (!user) throw problem("setup_done");
            return { user, ...signIn(exchange, user.id) };
          })
          .immediate();
        endSockets(ended);
        return { status: 201, body: userAnswer(user), cookies };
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
        const device = found && deviceOf(request, client.secure, found.id);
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
        // Another program can change them too, so this is in one transaction with the new session.
        const enter = database.transaction((before: User) => {
          const user = readUser(database, before.id);
          if (!user || user.disabled || !isSamePassword(before, user)) return undefined;
          return { user, ...signIn(exchange, user.id) };
        });
        const entered = isRight && found ? enter.immediate(found) : undefined;
        if (!entered) throw problem("wrong_credentials");
        giveBack();
        const { user, cookies, ended } = entered;
        endSockets(ended);
        if (needsNewHash(user.passwordHash)) void renewHash(user, password);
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
        const { ended, cookies } = database
          .transaction(() => {
            // If the password changed in the meantime, this session has ended.
            exchange.caller();
            const before = setPassword(database, user.id, passwordHash);
            const { ended, cookies } = signIn(exchange, user.id);
            return { ended: [...before, ...ended], cookies };
          })
          .immediate();
        endSockets(ended);
        return { status: 200, body: userAnswer(user), cookies };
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
