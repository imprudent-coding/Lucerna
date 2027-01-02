import { z } from "zod";
import { MAX_EXPLORATION_CELLS } from "./limits.ts";

const DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VALUES = new Map([...DIGITS].map((digit, value) => [digit.charCodeAt(0), value]));
const CHUNK = 8_190;

/** Length of `byteCount` bytes in base64, with padding. */
const encodedLength = (byteCount: number) => 4 * Math.ceil(byteCount / 3);

/**
 * One bit per cell, row by row and from the highest bit of each byte, in base64. The bits left over in
 * the last byte have no meaning. Its length depends on the cells: see `checkMask`.
 */
export const maskSchema = z
  .string()
  .max(encodedLength(MAX_EXPLORATION_CELLS / 8), { abort: true })
  .regex(/^[A-Za-z0-9+/]*={0,2}$/, { error: "bad_encoding", abort: true });

/** Whether a text that follows `maskSchema` has as many bytes as the cells need. */
export function checkMask(mask: string, cells: number): { length: number; isPadded: boolean } {
  const byteCount = Math.ceil(cells / 8);
  const length = encodedLength(byteCount);
  const padding = (3 - (byteCount % 3)) % 3;
  return { length, isPadded: mask.replace(/=+$/, "").length === length - padding };
}

/** The bytes of a mask. Browsers and servers do not share a function for it yet. */
export function decodeMask(mask: string): Uint8Array {
  const text = mask.replace(/=+$/, "");
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  let bits = 0;
  let next = 0;
  for (let index = 0; index < text.length; index++) {
    bits = (bits << 6) | (VALUES.get(text.charCodeAt(index)) ?? 0);
    if (index % 4 === 0) continue;
    bytes[next++] = bits >> (6 - (index % 4) * 2);
  }
  return bytes;
}

export function encodeMask(bytes: Uint8Array): string {
  const chunks: string[] = [];
  // A multiple of 3, so that only the last one has padding.
  for (let start = 0; start < bytes.length; start += CHUNK) {
    chunks.push(encodeChunk(bytes.subarray(start, start + CHUNK)));
  }
  return chunks.join("");
}

function encodeChunk(bytes: Uint8Array): string {
  let text = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const [a = 0, b, c] = [bytes[index], bytes[index + 1], bytes[index + 2]];
    const bits = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    text += DIGITS.charAt(bits >> 18) + DIGITS.charAt((bits >> 12) & 63);
    text += b === undefined ? "=" : DIGITS.charAt((bits >> 6) & 63);
    text += c === undefined ? "=" : DIGITS.charAt(bits & 63);
  }
  return text;
}
