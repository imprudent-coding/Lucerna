import { createHash, randomBytes } from "node:crypto";
import type { User } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { readUser, updateUser } from "./users.ts";

export const LOGIN_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
/** For each user. One more takes the place of the oldest. */
export const MAX_LOGINS = 20;
export const MAX_DEVICES = 20;

/** The session of a signed-in browser. */
export interface Login {
  /** The hash of its token, which does not open anything. */
  id: string;
  user: User;
  /** In milliseconds, as `Date.now()`. */
  expiresAt: number;
}

/** The token is random, so a fast hash without salt is enough. */
const hashToken = (token: string) => createHash("sha256").update(token).digest("base64url");

/** Returns the token, which is not stored and cannot be read again. */
export function createLogin(database: Database, userId: string): string {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  database.transaction(() => {
    database.prepare("DELETE FROM logins WHERE expires_at <= ?").run(now);
    database
      .prepare("INSERT INTO logins (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
      .run(hashToken(token), userId, now + LOGIN_DURATION_MS);
  })();
  return token;
}

/** Nothing if the token is wrong or expired, or the user is disabled. */
export function findLogin(database: Database, token: string): Login | undefined {
  const id = hashToken(token);
  const row = database
    .prepare<[string, number], { userId: string; expiresAt: number }>(
      `SELECT user_id AS userId, expires_at AS expiresAt FROM logins
       WHERE token_hash = ? AND expires_at > ?`,
    )
    .get(id, Date.now());
  const user = row && readUser(database, row.userId);
  return user && !user.disabled ? { id, user, expiresAt: row.expiresAt } : undefined;
}

/** The session with this id has not been ended. It can have expired. */
export function isLogin(database: Database, id: string): boolean {
  return database.prepare("SELECT 1 FROM logins WHERE token_hash = ?").get(id) !== undefined;
}

export function endLogin(database: Database, id: string): void {
  database.prepare("DELETE FROM logins WHERE token_hash = ?").run(id);
}

/** Returns the ids of those that ended, whose sockets must be closed. */
export function endLoginsOf(database: Database, userId: string): string[] {
  return database
    .prepare<[string], { id: string }>(
      "DELETE FROM logins WHERE user_id = ? RETURNING token_hash AS id",
    )
    .all(userId)
    .map(({ id }) => id);
}

/** Ends the oldest beyond `MAX_LOGINS`. Returns their ids, as `endLoginsOf`. */
export function endExcessLogins(database: Database, userId: string): string[] {
  return database
    .prepare<[string, number], { id: string }>(
      `DELETE FROM logins WHERE rowid IN (
         SELECT rowid FROM logins WHERE user_id = ?
         ORDER BY expires_at DESC, rowid DESC LIMIT -1 OFFSET ?
       ) RETURNING token_hash AS id`,
    )
    .all(userId, MAX_LOGINS)
    .map(({ id }) => id);
}

/**
 * Remembers the browser of someone who signed in, and forgets the one used least recently if there are
 * too many. Returns its token: the one it already had, if it was valid.
 */
export function rememberDevice(database: Database, userId: string, known?: string): string {
  const token = known ?? randomBytes(32).toString("base64url");
  database.transaction(() => {
    database.prepare("DELETE FROM devices WHERE token_hash = ?").run(hashToken(token));
    database
      .prepare("INSERT INTO devices (token_hash, user_id) VALUES (?, ?)")
      .run(hashToken(token), userId);
    database
      .prepare(
        `DELETE FROM devices WHERE order_used IN (
           SELECT order_used FROM devices WHERE user_id = ?
           ORDER BY order_used DESC LIMIT -1 OFFSET ?
         )`,
      )
      .run(userId, MAX_DEVICES);
  })();
  return token;
}

export function isDeviceOf(database: Database, userId: string, token: string): boolean {
  const row = database
    .prepare("SELECT 1 FROM devices WHERE token_hash = ? AND user_id = ?")
    .get(hashToken(token), userId);
  return row !== undefined;
}

/**
 * Gives the user a new password, and ends what the old one opened: the sessions, whose ids are
 * returned as by `endLoginsOf`, and the attempts of the browsers already known. Fails like `updateUser`.
 */
export function setPassword(
  database: Database,
  userId: string,
  passwordHash: string,
  changes: Partial<Pick<User, "disabled">> = {},
): string[] {
  return database
    .transaction(() => {
      updateUser(database, userId, (user) => ({ ...user, ...changes, passwordHash }));
      database.prepare("DELETE FROM devices WHERE user_id = ?").run(userId);
      return endLoginsOf(database, userId);
    })
    .immediate();
}
