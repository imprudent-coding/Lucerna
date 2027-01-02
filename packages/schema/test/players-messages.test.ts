import { expect, test } from "vitest";
import { parsePlayersMessage, PLAYERS_MESSAGES } from "../src/index.ts";

const read = (message: unknown) => parsePlayersMessage(JSON.stringify(message));

test.each(["image_ready", "image_failed"])(
  "the players' screen can say %s, with a file",
  (type) => {
    const message = { type, fileId: "x".repeat(100) };
    expect(read(message)).toEqual(message);
    expect(read({ ...message, fileId: "x".repeat(101) })).toBeUndefined();
    expect(read({ ...message, reason: "x" })).toBeUndefined();
    expect(read({ type })).toBeUndefined();
    expect(read({ type, fileId: "Hello, GM" })).toBeUndefined();
  },
);

test.each([
  ["a command", { type: "next_turn", requestId: "r1", from: { round: 1, creatureId: "k1" } }],
  ["an undo", { type: "undo", requestId: "r1", stepId: 1 }],
  ["a request of the GM", { type: "get_state" }],
  ["another opening", { type: "open_table", campaignId: "c1" }],
  ["a list", [{ type: "image_ready", fileId: "f1" }]],
  ["null", null],
])("it can say nothing else: %s", (_, message) => {
  expect(read(message)).toBeUndefined();
});

test("what is too long is not even read, and what is not JSON is nothing", () => {
  const text = JSON.stringify({ type: "image_ready", fileId: "f1" });
  expect(parsePlayersMessage(text.padEnd(PLAYERS_MESSAGES.maxLength))).toBeDefined();
  expect(parsePlayersMessage(text.padEnd(PLAYERS_MESSAGES.maxLength + 1))).toBeUndefined();
  for (const broken of ["", "{", "undefined", text.slice(1)]) {
    expect(parsePlayersMessage(broken)).toBeUndefined();
  }
});
