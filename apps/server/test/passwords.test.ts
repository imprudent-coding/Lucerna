import { scrypt, scryptSync } from "node:crypto";
import { expect, test, vi } from "vitest";
import { BusyError, hashPassword, needsNewHash, verifyPassword } from "../src/passwords.ts";

// The real one, which also remembers what it was asked.
vi.mock("node:crypto", async (importActual) => {
  const actual = await importActual<typeof import("node:crypto")>();
  return { ...actual, scrypt: vi.fn(actual.scrypt) };
});

const PASSWORD = "correct horse";

test("a hash has its costs and accepts only its password", async () => {
  const [hash, other] = await Promise.all([
    hashPassword(PASSWORD, "known"),
    hashPassword(PASSWORD, "known"),
  ]);
  expect(hash).toMatch(/^\$scrypt\$ln=15,r=8,p=3\$[\w-]{22}\$[\w-]{43}$/);
  expect(other).not.toBe(hash);
  expect(needsNewHash(hash)).toBe(false);
  expect(await verifyPassword(PASSWORD, hash, "known")).toBe(true);
  expect(await verifyPassword("correct horsE", hash, "known")).toBe(false);
});

test("a hash with other costs still works, and is known to be old", async () => {
  const salt = Buffer.from("0123456789abcdef");
  const key = scryptSync(PASSWORD, salt, 32, { N: 2 ** 10, r: 8, p: 1 });
  const old = `$scrypt$ln=10,r=8,p=1$${salt.toString("base64url")}$${key.toString("base64url")}`;
  expect(await verifyPassword(PASSWORD, old, "known")).toBe(true);
  expect(await verifyPassword("another one", old, "known")).toBe(false);
  expect(needsNewHash(old)).toBe(true);
});

test("without a hash, or with a damaged one, it answers no after the same work", async () => {
  const hash = `$scrypt$ln=15,r=8,p=3$${"A".repeat(22)}$${"A".repeat(43)}`;
  // Not the time, which depends on what else the computer is doing.
  const workFor = async (stored: string | undefined) => {
    vi.mocked(scrypt).mockClear();
    expect(await verifyPassword("another one", stored, "known")).toBe(false);
    return vi.mocked(scrypt).mock.calls.map(([password, salt, keyBytes, options]) => ({
      password,
      saltBytes: Buffer.byteLength(salt),
      keyBytes,
      options,
    }));
  };
  const usual = await workFor(hash);
  expect(usual).toHaveLength(1);
  expect(usual[0]?.options).toMatchObject({ N: 2 ** 15, r: 8, p: 3 });
  for (const stored of [undefined, "", "hash"]) expect(await workFor(stored)).toEqual(usual);
});

test("a hash of lower costs takes the same work as the others", async () => {
  const workFor = async (hash: string | undefined) => {
    vi.mocked(scrypt).mockClear();
    await verifyPassword("another one", hash, "known");
    return vi
      .mocked(scrypt)
      .mock.calls.map(([, , , { N = 0, r = 0, p = 0 }]) => N * r * p)
      .reduce((sum, work) => sum + work, 0);
  };
  const usual = await workFor(undefined);
  const rest = `$${"A".repeat(22)}$${"A".repeat(43)}`;
  for (const costs of ["ln=14,r=8,p=3", "ln=15,r=8,p=1", "ln=10,r=8,p=1"]) {
    expect(await workFor(`$scrypt$${costs}${rest}`), costs).toBe(usual);
  }
});

test("many at once wait in turn without stopping the server, and too many are refused", async () => {
  let ticks = 0;
  const timer = setInterval(() => ticks++, 10);
  const order: string[] = [];
  const done = (name: string) => () => order.push(name);
  // 2 run and 20 wait.
  const strangers = Array.from({ length: 22 }, () =>
    verifyPassword("x", undefined, "stranger").then(done("stranger")),
  );
  await expect(verifyPassword("x", undefined, "stranger")).rejects.toThrow(BusyError);
  const known = verifyPassword("x", undefined, "known").then(done("known"));
  await Promise.all([...strangers, known]);
  clearInterval(timer);
  expect(ticks).toBeGreaterThan(20);
  expect(order.indexOf("known")).toBeLessThan(5);
  // All the places are free again.
  await Promise.all([1, 2, 3].map(() => verifyPassword("x", undefined, "stranger")));
}, 30_000);
