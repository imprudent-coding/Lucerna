import { createHash, randomBytes } from "node:crypto";
import type { User } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { readUser } from "./users.ts";

export const LOGIN_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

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

export function readServerKey(database: Database): Buffer {
  const row = database.prepare<[], { key: Buffer }>("SELECT key FROM server_key").get();
  if (!row) throw new Error("The database has no server key");
  return row.key;
}
