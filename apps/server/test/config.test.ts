import path from "node:path";
import { expect, test } from "vitest";
import { readConfig } from "../src/config.ts";

test("without variables it uses the defaults for development", () => {
  expect(readConfig({ LUCERNA_PORT: "" })).toEqual({
    ok: true,
    config: {
      production: false,
      host: "127.0.0.1",
      port: 3000,
      dataDir: path.resolve("data"),
      allowedOrigins: [],
      setupCode: undefined,
      trustedProxies: [],
    },
  });
});

test("in production it listens on every address and uses /data", () => {
  expect(readConfig({ NODE_ENV: "production" })).toMatchObject({
    config: { production: true, host: "0.0.0.0", dataDir: path.resolve("/data") },
  });
});

test("reads every variable", () => {
  const result = readConfig({
    LUCERNA_HOST: "::1",
    LUCERNA_PORT: "8080",
    LUCERNA_DATA_DIR: "/srv/lucerna",
    LUCERNA_ALLOWED_ORIGINS: "https://Table.example.com/, http://192.168.1.5:3000",
  });
  expect(result).toMatchObject({
    config: {
      host: "::1",
      port: 8080,
      dataDir: path.resolve("/srv/lucerna"),
      allowedOrigins: ["https://table.example.com", "http://192.168.1.5:3000"],
    },
  });
});

test.each(["abc", "-1", "65536", "80.5", "0x50", "1e3"])("refuses the port %s", (port) => {
  const result = readConfig({ LUCERNA_PORT: port });
  expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining("LUCERNA_PORT")] });
});

test.each(["*", "table.example.com", "ftp://a.example", "https://a.example/x", "https://u:p@a.b"])(
  "refuses the origin %s",
  (origin) => {
    const result = readConfig({ LUCERNA_ALLOWED_ORIGINS: origin });
    expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining(origin)] });
  },
);

test("the setup code must be long, and is not in the message", () => {
  expect(readConfig({ LUCERNA_SETUP_CODE: " a long enough code " })).toMatchObject({
    config: { setupCode: "a long enough code" },
  });
  const result = readConfig({ LUCERNA_SETUP_CODE: "short code" });
  expect(result).toMatchObject({
    ok: false,
    problems: [expect.stringContaining("LUCERNA_SETUP_CODE")],
  });
  expect(JSON.stringify(result)).not.toContain("short code");
});

test("reads addresses and ranges of proxies", () => {
  const trustedProxies = ["10.0.0.1", "172.18.0.0/16", "::1", "fd00::/8"];
  expect(readConfig({ LUCERNA_TRUSTED_PROXIES: trustedProxies.join(" , ") })).toMatchObject({
    config: { trustedProxies },
  });
});

test.each([
  "proxy",
  "10.0.0",
  "10.0.0.0/33",
  "10.0.0.0/",
  "10.0.0.0/8/8",
  "::/129",
  "fe80::1%eth0",
])("refuses the proxy %s", (proxy) => {
  const result = readConfig({ LUCERNA_TRUSTED_PROXIES: proxy });
  expect(result).toMatchObject({ ok: false, problems: [expect.stringContaining(`"${proxy}"`)] });
});

test("reports all the problems together", () => {
  const result = readConfig({ LUCERNA_PORT: "abc", LUCERNA_ALLOWED_ORIGINS: "a, b" });
  expect(result).toMatchObject({ ok: false, problems: { length: 3 } });
});
