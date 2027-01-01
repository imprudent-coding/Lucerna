import type { IncomingMessage } from "node:http";
import { BlockList, isIP, isIPv6 } from "node:net";
import { log } from "./log.ts";

/** Who sent a request, as far as the server can know. */
export interface Client {
  address: string;
  /** The browser uses HTTPS, according to a trusted proxy: the server itself has only HTTP. */
  secure: boolean;
}

export type ReadClient = (request: IncomingMessage) => Client;

/** `X-Forwarded-*` headers count only if each proxy that wrote them is in the list. */
export function createClientReader(trustedProxies: readonly string[]): ReadClient {
  const trusted = new BlockList();
  for (const text of trustedProxies) {
    const [address = "", prefix] = text.split("/");
    if (prefix === undefined) trusted.addAddress(address, family(address));
    else trusted.addSubnet(address, Number(prefix), family(address));
  }
  const isTrusted = (address: string) => trusted.check(address, family(address));

  let hasWarned = false;

  return ({ socket, headers }) => {
    let address = plainAddress(socket.remoteAddress ?? "") ?? "::";
    if (!isTrusted(address)) {
      if (headers["x-forwarded-for"] !== undefined && !hasWarned) {
        hasWarned = true;
        log.warn(
          "Ignored the X-Forwarded headers of an unknown proxy. If it is yours, add it to LUCERNA_TRUSTED_PROXIES",
        );
      }
      return { address, secure: false };
    }
    // Each proxy adds at the end the address it saw, so what the client made up is at the start.
    const hops = listOf(headers["x-forwarded-for"]);
    while (isTrusted(address)) {
      const previous = plainAddress(hops.pop() ?? "");
      if (previous === undefined) break;
      address = previous;
    }
    return { address, secure: listOf(headers["x-forwarded-proto"]).at(-1) === "https" };
  };
}

/** An address, or a range such as 10.0.0.0/8. */
export function isProxy(text: string): boolean {
  const [address = "", prefix, ...rest] = text.split("/");
  const version = isIP(address);
  if (version === 0 || address.includes("%") || rest.length > 0) return false;
  return prefix === undefined || (/^\d{1,3}$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128)); // prettier-ignore
}

/** An IPv6 address counts with its network, because one customer usually has all of it. */
export function networkOf(address: string): string {
  if (!isIPv6(address)) return address;
  const [start = "", end] = address.split("::");
  const groups = start === "" ? [] : start.split(":");
  const last = end ? end.split(":") : [];
  const all = [...groups, ...Array<string>(Math.max(0, 8 - groups.length - last.length)).fill("0"), ...last]; // prettier-ignore
  return all.slice(0, 4).join(":");
}

/**
 * Browsers let any site send requests and open sockets to any address, but they always tell which
 * site it is. The `Host` header is the one of the page only if the proxy, when there is one, leaves
 * it unchanged.
 */
export function isOriginAllowed(
  { headers }: IncomingMessage,
  allowed: readonly string[],
  secure: boolean,
): boolean {
  const origin = URL.parse(headers.origin ?? "");
  if (!origin) return false;
  if (allowed.length > 0) return allowed.includes(origin.origin);
  // Without HTTPS the page could be the work of someone on the network.
  if (secure && origin.protocol !== "https:") return false;
  return origin.host !== "" && origin.host === headers.host?.toLowerCase();
}

const family = (address: string) => (isIPv6(address) ? "ipv6" : "ipv4");

/** In one form: without the zone, and an IPv4 address inside an IPv6 one as IPv4. */
function plainAddress(text: string): string | undefined {
  const address = text.trim().replace(/%.*$/, "");
  const version = isIP(address);
  if (version === 0) return undefined;
  if (version === 4) return address;
  const short = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(short);
  if (!mapped) return short;
  const [high, low] = [parseInt(mapped[1] ?? "", 16), parseInt(mapped[2] ?? "", 16)];
  return [high >> 8, high & 255, low >> 8, low & 255].join(".");
}

/** Node gives a repeated header as one text, or as a list when it is not one it knows. */
function listOf(header: string | string[] | undefined): string[] {
  const text = Array.isArray(header) ? header.join(",") : (header ?? "");
  return text === "" ? [] : text.split(",").map((part) => part.trim());
}
