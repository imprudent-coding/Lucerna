import { scryptSync } from "node:crypto";
import { expect, test } from "vitest";
import { BusyError, hashPassword, needsNewHash, verifyPassword } from "../src/passwords.ts";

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
  const hash = await hashPassword(PASSWORD, "known");
  const time = async (stored: string | undefined) => {
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const start = performance.now();
      expect(await verifyPassword("another one", stored, "known")).toBe(false);
      times.push(performance.now() - start);
    }
    return Math.min(...times);
  };
  const usual = await time(hash);
  for (const stored of [undefined, "", "hash"]) {
    const ratio = (await time(stored)) / usual;
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(2.5);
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
