import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * One of the equivalent choices of OWASP for scrypt, with 32 MiB. They are written in each hash, so
 * raising them here does not make the old ones useless: see `needsNewHash`.
 */
const COST = { ln: 15, r: 8, p: 3 };
type Cost = typeof COST;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** So at most 64 MiB, and half of the threads that Node also uses for files. */
const MAX_RUNNING = 2;
/** In each of the two queues. Beyond that, the wait would be longer than people accept. */
const MAX_WAITING = 20;

/** Too many passwords to check at the same time. */
export class BusyError extends Error {
  override readonly name = "BusyError";
}

let running = 0;
/** Those of people already known come first, so that strangers cannot keep them waiting. */
const waiting = { known: [] as (() => void)[], stranger: [] as (() => void)[] };
export type Queue = keyof typeof waiting;

async function inTurn<Result>(queue: Queue, work: () => Promise<Result>): Promise<Result> {
  if (running >= MAX_RUNNING) {
    if (waiting[queue].length >= MAX_WAITING) throw new BusyError();
    // Whoever finishes leaves its place to this one, so `running` stays the same.
    await new Promise<void>((resolve) => waiting[queue].push(resolve));
  } else running++;
  try {
    return await work();
  } finally {
    const next = waiting.known.shift() ?? waiting.stranger.shift();
    if (next) next();
    else running--;
  }
}

function derive(password: string, salt: Buffer, { ln, r, p }: Cost): Promise<Buffer> {
  const N = 2 ** ln;
  // Twice what the algorithm needs, as Node refuses a limit that is just enough.
  const options = { N, r, p, maxmem: 256 * r * (N + p) };
  return new Promise((resolve, reject) =>
    scrypt(password, salt, KEY_BYTES, options, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}

/** The time it takes is in proportion to this. */
const workOf = ({ ln, r, p }: Cost) => 2 ** ln * r * p;

const write = ({ ln, r, p }: Cost, salt: Buffer, key: Buffer) =>
  `$scrypt$ln=${ln},r=${r},p=${p}$${salt.toString("base64url")}$${key.toString("base64url")}`;

function read(hash: string): { cost: Cost; salt: Buffer; key: Buffer } | undefined {
  const match = /^\$scrypt\$ln=(\d+),r=(\d+),p=(\d+)\$([\w-]+)\$([\w-]+)$/.exec(hash);
  if (!match) return undefined;
  const [, ln, r, p, salt = "", key = ""] = match;
  return {
    cost: { ln: Number(ln), r: Number(r), p: Number(p) },
    salt: Buffer.from(salt, "base64url"),
    key: Buffer.from(key, "base64url"),
  };
}

export async function hashPassword(password: string, queue: Queue): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  return write(COST, salt, await inTurn(queue, () => derive(password, salt, COST)));
}

/** No password has this one. */
const NOBODY = { cost: COST, salt: randomBytes(SALT_BYTES), key: randomBytes(KEY_BYTES) };

/**
 * Without a hash, or with one that it cannot read, it takes the same time and answers no. With one of
 * lower costs it does the rest of the work too, or a quick answer would tell that the name exists.
 */
export async function verifyPassword(
  password: string,
  hash: string | undefined,
  queue: Queue,
): Promise<boolean> {
  const { cost, salt, key } = (hash !== undefined && read(hash)) || NOBODY;
  const derived = await inTurn(queue, async () => {
    const key = await derive(password, salt, cost);
    const p = Math.round(workOf(COST) / workOf({ ...cost, p: 1 })) - cost.p;
    if (p > 0) await derive(password, salt, { ...cost, p });
    return key;
  });
  return key.length === derived.length && timingSafeEqual(derived, key);
}

/** The hash was made with other costs than those of today. */
export function needsNewHash(hash: string): boolean {
  const cost = read(hash)?.cost;
  return cost?.ln !== COST.ln || cost.r !== COST.r || cost.p !== COST.p;
}
