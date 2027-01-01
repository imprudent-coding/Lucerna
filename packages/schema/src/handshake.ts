import { z } from "zod";
import type { ProtocolError } from "./protocol-errors.ts";

/** Raised by every change that a client or a server of the previous version would not understand. */
export const PROTOCOL_VERSION = 1;

/**
 * Close code of a socket whose session has ended: the client must sign in again, not just reconnect.
 */
export const SESSION_ENDED = 4001;

/** The first message of every client. */
export const helloSchema = z.strictObject({
  type: z.literal("hello"),
  protocolVersion: z.literal(PROTOCOL_VERSION),
});
export type Hello = z.infer<typeof helloSchema>;

export type HelloResult = { ok: true; hello: Hello } | { ok: false; error: ProtocolError };

/** The part of a hello that no version may change. */
const anyHelloSchema = z.looseObject({ type: z.literal("hello"), protocolVersion: z.int() });

/** Reads the first message. The version comes first: another one may have other fields. */
export function parseHello(input: unknown): HelloResult {
  const any = anyHelloSchema.safeParse(input);
  if (any.success && any.data.protocolVersion !== PROTOCOL_VERSION) {
    const params = { supported: PROTOCOL_VERSION, received: any.data.protocolVersion };
    return { ok: false, error: { code: "unsupported_protocol_version", params } };
  }
  const result = helloSchema.safeParse(input);
  if (result.success) return { ok: true, hello: result.data };
  return { ok: false, error: { code: "hello_expected", params: {} } };
}
