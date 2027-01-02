import { networkOf } from "./client.ts";
import type { Database } from "./database.ts";
import { createLimiter } from "./limiter.ts";
import { findPlayersLink, isPlayersKey, type OpenPlayersLink } from "./storage/index.ts";

/** For a link that can work again. As long as after too many wrong keys, so that nobody can tell the two apart. */
const PAUSE_SECONDS = 10;

/** What a key opens, if it is right. `seconds` is how long to wait before showing it again, or 0. */
export type CheckPlayersKey = (
  key: string,
  address: string,
) => { link?: OpenPlayersLink; seconds: number };

/**
 * Wrong keys are counted for each network. A right one is accepted in any case: a key cannot be guessed, and
 * the players' screen often shares its address with everyone else. One whose owner is disabled may come back, so
 * its screen has to try again.
 */
export function createKeyCheck(database: Database): CheckPlayersKey {
  const wrongKeys = createLimiter({ burst: 20, everyMs: 10_000 });
  return (key, address) => {
    const link = findPlayersLink(database, key);
    if (link) return { link, seconds: 0 };
    if (isPlayersKey(database, key)) return { seconds: PAUSE_SECONDS };
    return { seconds: wrongKeys.take(networkOf(address)) };
  };
}
