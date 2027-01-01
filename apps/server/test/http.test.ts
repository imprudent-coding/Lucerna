import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { symlinkSync } from "node:fs";
import path from "node:path";
import { expect, onTestFinished, test } from "vitest";
import { createHealthCheck, openDatabase } from "../src/database.ts";
import { createRequestListener } from "../src/http.ts";
import { loadWebFiles } from "../src/web-files.ts";
import { get, HASHED_SCRIPT, start, temporaryFolder, webFolder } from "./helpers.ts";

test("health answers ok and nothing else", async () => {
  const { port } = await start();
  const { status, body, headers } = await get(port, "/health");
  expect(status).toBe(200);
  expect(JSON.parse(body)).toEqual({ status: "ok" });
  expect(headers["cache-control"]).toBe("no-store");
});

test("health answers 503 with a code when the database does not answer", async () => {
  const database = openDatabase(temporaryFolder());
  const server = createServer(
    createRequestListener({
      webFiles: new Map(),
      isHealthy: createHealthCheck(database),
      api: () => {},
    }),
  );
  onTestFinished(() => void server.close());
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  expect((await get(port, "/health")).status).toBe(200);

  database.close();
  const { status, body } = await get(port, "/health");
  expect(status).toBe(503);
  expect(JSON.parse(body)).toEqual({
    status: "error",
    error: { code: "internal_error", params: {} },
  });
});

test.each(["/", "/demo", "/demo/", "/?seed=2", "/demo?seed=2"])(
  "%s is the page, checked again at every visit",
  async (target) => {
    const { port } = await start();
    const { status, headers, body } = await get(port, target);
    expect(status).toBe(200);
    expect(body).toContain("Test page");
    expect(headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(headers["cache-control"]).toBe("no-cache");
  },
);

test("only files with a hash in the name are kept for long", async () => {
  const { port } = await start();
  const hashed = await get(port, HASHED_SCRIPT);
  expect(hashed.headers["content-type"]).toBe("text/javascript; charset=utf-8");
  expect(hashed.headers["cache-control"]).toBe("public, max-age=31536000, immutable");

  const plain = await get(port, "/assets/plain.css");
  expect(plain.headers["content-type"]).toBe("text/css; charset=utf-8");
  expect(plain.headers["cache-control"]).toBe("no-cache");
});

test.each(["/", "/health", "/missing"])("%s has the security headers", async (target) => {
  const { port } = await start();
  const { headers } = await get(port, target);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["content-security-policy"]).not.toContain("unsafe");
});

test.each([
  "/missing",
  "/demo/other",
  "/assets",
  "/assets/",
  "/../secret.txt",
  "/assets/../../secret.txt",
  "/..%2fsecret.txt",
  "/%2e%2e/secret.txt",
  "/%2e%2e%2fsecret.txt",
  "/..%5csecret.txt",
  "/..\\secret.txt",
  "/%252e%252e%252fsecret.txt",
  "//secret.txt",
  "/index.html%00",
  "/%",
  "http://127.0.0.1/../secret.txt",
  "/__proto__",
])("%s is not found", async (target) => {
  const { port } = await start();
  expect(await get(port, target)).toMatchObject({ status: 404, body: "" });
});

test("a path that does not start with a slash is refused", async () => {
  const { port } = await start();
  expect(await get(port, "../secret.txt")).toMatchObject({ status: 400, body: "" });
});

test("HEAD has no body, and other methods are refused", async () => {
  const { port } = await start();
  const head = await get(port, "/", "HEAD");
  expect(head).toMatchObject({ status: 200, body: "" });
  expect(head.headers["content-length"]).toBe("24");

  const post = await get(port, "/health", "POST");
  expect(post).toMatchObject({ status: 405, headers: { allow: "GET, HEAD" }, body: "" });
});

test("links in the folder are not followed", () => {
  const folder = webFolder();
  const outside = path.join(folder, "..");
  symlinkSync(path.join(outside, "secret.txt"), path.join(folder, "file.txt"));
  symlinkSync(outside, path.join(folder, "assets/folder"), "dir");
  const names = [...loadWebFiles(folder).keys()].sort();
  expect(names).toEqual(
    ["/", HASHED_SCRIPT, "/assets/plain.css", "/demo", "/demo/", "/index.html"].sort(),
  );
});

test("an interface that is not built has no files", () => {
  expect(loadWebFiles(`${temporaryFolder()}/missing`).size).toBe(0);
});
