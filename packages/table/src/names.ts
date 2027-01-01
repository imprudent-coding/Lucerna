import { MAX_NAME_LENGTH } from "@lucerna/schema";

/** More digits than these are part of the name, not a number given here. */
const MAX_DIGITS = 6;
const NUMBER = new RegExp(` (\\d{1,${MAX_DIGITS}})$`);

/** "Guard 4" and "Guard 5", if the highest number in use is 3. Gaps are not filled. */
export function nextNames(name: string, used: readonly string[], count: number): string[] {
  const base = shorten(name);
  // A loop, because a list of arguments as long as a large campaign does not fit the stack.
  let highest = 0;
  for (const other of used) {
    const match = NUMBER.exec(other);
    if (match && other.slice(0, match.index) === base)
      highest = Math.max(highest, Number(match[1]));
  }
  return numbered(base, highest + 1, count);
}

/** "Guard 4" for a copy of "Guard 1", and "Mira 2" for a copy of "Mira". */
export function nameOfCopy(name: string, used: readonly string[]): string {
  const base = shorten(name.replace(NUMBER, ""));
  const [next = base] = nextNames(base, [...used, `${base} 1`], 1);
  return next;
}

function numbered(base: string, first: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${base} ${first + index}`);
}

/** Leaves room for the number, without cutting a character made of two units. */
function shorten(name: string): string {
  const max = MAX_NAME_LENGTH - MAX_DIGITS - 2;
  if (name.length <= max) return name;
  let short = "";
  for (const character of name) {
    if (short.length + character.length > max) break;
    short += character;
  }
  return short.trimEnd();
}
