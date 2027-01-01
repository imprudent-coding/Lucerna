import type { IncomingMessage } from "node:http";
import { expect, test } from "vitest";
import { createClientReader, networkOf } from "../src/client.ts";

const from = (remoteAddress: string, forwardedFor?: string, proto?: string) =>
  ({
    socket: { remoteAddress },
    headers: { "x-forwarded-for": forwardedFor, "x-forwarded-proto": proto },
  }) as unknown as IncomingMessage;

test("without trusted proxies the headers are ignored", () => {
  const read = createClientReader([]);
  expect(read(from("127.0.0.1", "1.2.3.4", "https"))).toEqual({
    address: "127.0.0.1",
    secure: false,
  });
});

test.each([
  ["a trusted proxy tells the client", "10.0.0.1", "1.2.3.4", "1.2.3.4", true],
  ["a stranger cannot", "9.9.9.9", "1.2.3.4", "9.9.9.9", false],
  ["what the client made up is ignored", "10.0.0.1", "6.6.6.6, 1.2.3.4", "1.2.3.4", true],
  ["a made up trusted address too", "10.0.0.1", "10.0.0.9, 1.2.3.4", "1.2.3.4", true],
  ["two proxies in a row", "10.0.0.1", "1.2.3.4, 10.0.0.2", "1.2.3.4", true],
  ["garbage stops the search", "10.0.0.1", "1.2.3.4, garbage", "10.0.0.1", true],
  ["no header", "10.0.0.1", undefined, "10.0.0.1", true],
  ["an IPv4 address inside IPv6", "::ffff:10.0.0.1", "::ffff:1.2.3.4", "1.2.3.4", true],
  ["an IPv6 proxy", "fd00::1", "2001:DB8:0::1", "2001:db8::1", true],
  ["a zone", "fe80::1%eth0", "1.2.3.4", "fe80::1", false],
])("%s", (_, remote, forwardedFor, address, secure) => {
  const read = createClientReader(["10.0.0.0/24", "fd00::/8"]);
  expect(read(from(remote, forwardedFor, "https"))).toEqual({ address, secure });
});

test.each([
  ["http", false],
  ["https, http", false],
  ["http, https", true],
  [undefined, false],
])("the last X-Forwarded-Proto counts: %s", (proto, secure) => {
  const read = createClientReader(["10.0.0.1"]);
  expect(read(from("10.0.0.1", "1.2.3.4", proto)).secure).toBe(secure);
});

test("IPv6 addresses of the same network count as one", () => {
  expect(networkOf("1.2.3.4")).toBe("1.2.3.4");
  expect(networkOf("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2");
  expect(networkOf("2001:db8::6")).toBe("2001:db8:0:0");
  expect(networkOf("2001:db8:0:0:9::6")).toBe("2001:db8:0:0");
  expect(networkOf("::1")).toBe("0:0:0:0");
});
