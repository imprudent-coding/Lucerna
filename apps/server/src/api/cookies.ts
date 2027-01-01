import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { LOGIN_DURATION_MS } from "../storage/index.ts";

const SESSION = "lucerna_session";
const DEVICE = "lucerna_device";
const DEVICE_DURATION_MS = 365 * 24 * 60 * 60 * 1000;

/** Browsers accept this prefix only over HTTPS, and only from the site itself. */
const fullName = (name: string, secure: boolean) => (secure ? `__Host-${name}` : name);

function readCookie(request: IncomingMessage, name: string, secure: boolean): string | undefined {
  const start = `${fullName(name, secure)}=`;
  const parts = (request.headers.cookie ?? "").split(";").map((part) => part.trim());
  return parts.find((part) => part.startsWith(start))?.slice(start.length);
}

function writeCookie(name: string, value: string, durationMs: number, secure: boolean): string {
  const maxAge = Math.floor(durationMs / 1000);
  return `${fullName(name, secure)}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

export const readSessionToken = (request: IncomingMessage, secure: boolean) =>
  readCookie(request, SESSION, secure);

export const sessionCookie = (token: string, secure: boolean) =>
  writeCookie(SESSION, token, LOGIN_DURATION_MS, secure);

export const noSessionCookie = (secure: boolean) => writeCookie(SESSION, "", 0, secure);

/**
 * Tells that someone already signed in with this account from this browser. It opens nothing: it only
 * keeps the attempts of others from stopping them.
 */
export function deviceCookie(userId: string, key: Buffer, secure: boolean): string {
  const id = randomBytes(16).toString("base64url");
  return writeCookie(DEVICE, `${id}.${sign(id, userId, key)}`, DEVICE_DURATION_MS, secure);
}

/** The id of the browser, if the cookie is for this user. */
export function readDevice(
  request: IncomingMessage,
  userId: string,
  key: Buffer,
  secure: boolean,
): string | undefined {
  const [id = "", signature = ""] = (readCookie(request, DEVICE, secure) ?? "").split(".");
  const given = Buffer.from(signature);
  const expected = Buffer.from(sign(id, userId, key));
  return given.length === expected.length && timingSafeEqual(given, expected) ? id : undefined;
}

const sign = (id: string, userId: string, key: Buffer) =>
  createHmac("sha256", key).update(`${id}.${userId}`).digest("base64url");
