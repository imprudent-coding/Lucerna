import { randomBytes, randomUUID } from "node:crypto";
import { canOpenTable } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { inCampaign, type CampaignRef } from "./campaigns.ts";
import { readUser } from "./users.ts";

/** See docs/decisions/0019-players-link.md for why the key is stored as it is. */
interface PlayersLink {
  /** In the address of the images. It is not secret. */
  id: string;
  /** The secret: who has it sees the players' screen. */
  key: string;
}

/** A link that works now, with what it opens. */
export interface OpenPlayersLink extends PlayersLink {
  ref: CampaignRef;
}

const KEY_BYTES = 32;

export function readPlayersLink(database: Database, ref: CampaignRef): PlayersLink | undefined {
  return inCampaign(database, ref, "read", () =>
    database
      .prepare<[string], PlayersLink>("SELECT id, key FROM players_links WHERE campaign_id = ?")
      .get(ref.campaignId),
  );
}

/** The old link, if there is one, does not work any more: the caller must close its screens. */
export function createPlayersLink(database: Database, ref: CampaignRef): PlayersLink {
  const link = { id: randomUUID(), key: randomBytes(KEY_BYTES).toString("base64url") };
  inCampaign(database, ref, "write", () =>
    database
      .prepare("INSERT OR REPLACE INTO players_links (campaign_id, id, key) VALUES (?, ?, ?)")
      .run(ref.campaignId, link.id, link.key),
  );
  return link;
}

/** The caller must close its screens. */
export function deletePlayersLink(database: Database, ref: CampaignRef): void {
  inCampaign(database, ref, "write", () =>
    database.prepare("DELETE FROM players_links WHERE campaign_id = ?").run(ref.campaignId),
  );
}

export const findPlayersLink = (database: Database, key: string) => find(database, "key", key);

/** Whether the key has a link, even if the owner of its campaign cannot run it now. */
export const isPlayersKey = (database: Database, key: string): boolean =>
  database.prepare("SELECT 1 FROM players_links WHERE key = ?").get(key) !== undefined;

export const findPlayersLinkById = (database: Database, id: string) => find(database, "id", id);

/** Nothing if it does not exist, or the owner of the campaign can no longer run it. */
function find(
  database: Database,
  column: "id" | "key",
  value: string,
): OpenPlayersLink | undefined {
  const row = database
    .prepare<[string], PlayersLink & CampaignRef>(
      `SELECT players_links.id, key, campaign_id AS campaignId, owner_id AS ownerId
       FROM players_links JOIN campaigns ON campaigns.id = campaign_id
       WHERE players_links.${column} = ?`,
    )
    .get(value);
  if (!row) return undefined;
  const { id, key, campaignId, ownerId } = row;
  const owner = readUser(database, ownerId);
  if (!owner || owner.disabled || !canOpenTable(owner.role)) return undefined;
  return { id, key, ref: { ownerId, campaignId } };
}
