import { describe, expect, test } from "vitest";
import {
  apiErrorSchema,
  changeUserRequestSchema,
  createUserRequestSchema,
  loginRequestSchema,
  parseEntity,
  setupRequestSchema,
  userResponseSchema,
} from "../src/index.ts";

const user = { name: "Ada", password: "correct horse", role: "gm" };

describe("passwords", () => {
  test.each([
    ["eleven characters", "x".repeat(11), { min: 12 }],
    ["more than 256", "x".repeat(257), { max: 256 }],
    // One character that becomes eighteen.
    ["too long once normalized", "\ufdfa".repeat(20), { max: 256 }],
  ])("refuses %s", (_, password, limits) => {
    expect(parseEntity(createUserRequestSchema, { ...user, password })).toEqual({
      ok: false,
      errors: [{ code: "out_of_range", path: ["password"], params: { of: "length", ...limits } }],
      truncated: false,
    });
  });

  test("accepts from 12 to 256 characters, spaces included", () => {
    for (const password of ["x".repeat(12), "x".repeat(256), "  two words  "]) {
      expect(createUserRequestSchema.parse({ ...user, password }).password).toBe(password);
    }
  });

  test("is the same however the keyboard writes its letters", () => {
    const password = (text: string) =>
      loginRequestSchema.parse({ name: "Ada", password: text }).password;
    expect(password("perche\u0301")).toBe(password("perch\u00e9"));
  });

  test("signing in has no minimum, so that raising it locks nobody out", () => {
    expect(loginRequestSchema.safeParse({ name: "Ada", password: "x" }).success).toBe(true);
  });
});

test("requests refuse fields that they do not know", () => {
  const setup = { code: "code", name: "Ada", password: "correct horse", role: "administrator" };
  expect(setupRequestSchema.safeParse(setup).success).toBe(false);
  expect(changeUserRequestSchema.safeParse({ passwordHash: "x" }).success).toBe(false);
  expect(changeUserRequestSchema.safeParse({ name: "x" }).success).toBe(false);
});

test("the answer with a user has no room for the hash", () => {
  const answer = { user: { id: "u1", name: "Ada", role: "gm", disabled: false } };
  expect(userResponseSchema.safeParse(answer).success).toBe(true);
  const leak = { user: { ...answer.user, passwordHash: "hash" } };
  expect(userResponseSchema.safeParse(leak).success).toBe(false);
});

test("an error has the parameters of its code only", () => {
  const wait = { code: "too_many_attempts", params: { seconds: 5 } };
  expect(apiErrorSchema.safeParse(wait).success).toBe(true);
  expect(apiErrorSchema.safeParse({ ...wait, code: "wrong_credentials" }).success).toBe(false);
});
