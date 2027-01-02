import { networkOf } from "./client.ts";
import type { Database } from "./database.ts";
import { createLimiter } from "./limiter.ts";
import { findPlayersLink, type OpenPlayersLink } from "./storage/index.ts";

/** What a key opens, if it is right. `seconds` is how long to wait after too many wrong ones, or 0. */
export type CheckPlayersKey = (
  key: string,
  address: string,
) => { link?: OpenPlayersLink; seconds: number };

/**
 * Wrong keys are counted for each network. A right one is accepted in any case: a key cannot be guessed, and
 * the players' screen often shares its address with everyone else.
 */
export function createKeyCheck(database: Database): CheckPlayersKey {
  const wrongKeys = createLimiter({ burst: 20, everyMs: 10_000 });
  return (key, address) => {
    const link = findPlayersLink(database, key);
    return link ? { link, seconds: 0 } : { seconds: wrongKeys.take(networkOf(address)) };
  };
}
