import { expect, test } from "vitest";
import { decodeMask, encodeMask, explorationSchema, parseEntity } from "../src/index.ts";

/** The same bytes from the same seed. */
function randomBytes(length: number, seed: number): Uint8Array {
  let value = seed;
  return Uint8Array.from({ length }, () => {
    value = (Math.imul(value, 1_103_515_245) + 12_345) | 0;
    return value >>> 16;
  });
}

test("masks of any length are the base64 of their bytes, in both directions", () => {
  const lengths = [...Array(200).keys(), 8_189, 8_190, 8_191, 8_192, 16_381, 131_072];
  for (const length of lengths) {
    const bytes = randomBytes(length, length + 1);
    const mask = Buffer.from(bytes).toString("base64");
    expect(encodeMask(bytes) === mask, `${length} bytes`).toBe(true);
    expect(Buffer.from(decodeMask(mask)).equals(bytes), `${length} bytes`).toBe(true);
  }
});

test("a mask made for any number of cells is accepted, and one of another size is not", () => {
  for (let columns = 1; columns <= 40; columns++) {
    const rows = (columns * 7) % 31 + 1; // prettier-ignore
    const bytes = randomBytes(Math.ceil((columns * rows) / 8), columns);
    const mask = encodeMask(bytes);
    const longer = encodeMask(randomBytes(bytes.length + 1, columns));
    const fields = { sceneId: "s1", cellSize: 9, columns, rows, seen: mask };
    const isValid = (change: object) => parseEntity(explorationSchema, { ...fields, ...change }).ok;
    expect(isValid({ covered: mask, revealed: mask })).toBe(true);
    for (const key of ["seen", "covered", "revealed"]) {
      expect(isValid({ [key]: longer })).toBe(false);
      expect(isValid({ [key]: "" })).toBe(false);
    }
  }
});
