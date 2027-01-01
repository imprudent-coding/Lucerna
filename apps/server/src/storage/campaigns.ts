import { campaignSchema, type Campaign, type GameState, type Session } from "@lucerna/schema";
import type { Database } from "../database.ts";
import {
  putEntity,
  readRow,
  readRows,
  readSession,
  selectRow,
  selectRows,
  SESSIONS,
  TABLES,
  validate,
  type CampaignEntities,
  type EntityKind,
  type Listing,
  type Row,
} from "./entities.ts";
import { explainConstraints, StorageError } from "./errors.ts";
import { checkReferences } from "./references.ts";

const TABLE = "campaigns";

/** A campaign as its owner sees it. With another owner, it does not exist. */
export interface CampaignRef {
  ownerId: string;
  campaignId: string;
}

/**
 * Runs the work in one transaction, after checking that the campaign exists and has this owner.
 * Everything that touches the data of a campaign passes through here.
 */
export function inCampaign<Result>(
  database: Database,
  { ownerId, campaignId }: CampaignRef,
  mode: "read" | "write",
  work: (revision: number) => Result,
): Result {
  const run = database.transaction(() => {
    const row = database
      .prepare<[string, string], { revision: number }>(
        "SELECT revision FROM campaigns WHERE id = ? AND owner_id = ?",
      )
      .get(campaignId, ownerId);
    if (!row) throw new StorageError("not_found", `Campaign ${campaignId} does not exist`);
    return work(row.revision);
  });
  return mode === "write" ? run.immediate() : run.deferred();
}

/** A campaign has one session from the start, so that its table can always be loaded. */
export function createCampaign(database: Database, input: Campaign, session: Session): Campaign {
  const campaign = validate(TABLE, campaignSchema, input);
  database
    .transaction(() => {
      explainConstraints(`Campaign ${campaign.id}`, () =>
        database
          .prepare("INSERT INTO campaigns (id, data) VALUES (?, ?)")
          .run(campaign.id, JSON.stringify(campaign)),
      );
      const stored = putEntity(database, SESSIONS, campaign.id, session);
      checkReferences(database, campaign.id, { campaign, session: stored, scenes: [] });
    })
    .immediate();
  return campaign;
}

export function listCampaigns(database: Database, ownerId: string): Listing<Campaign> {
  const rows = database
    .prepare<[string], Row>("SELECT id, data FROM campaigns WHERE owner_id = ? ORDER BY rowid")
    .all(ownerId);
  return readRows(TABLE, campaignSchema, rows);
}

/** With all that belongs to it. */
export function deleteCampaign(database: Database, ref: CampaignRef): void {
  inCampaign(database, ref, "write", () => {
    database.prepare("DELETE FROM campaigns WHERE id = ?").run(ref.campaignId);
  });
}

/** It grows by one with each saved change of the campaign. */
export function readRevision(database: Database, ref: CampaignRef): number {
  return inCampaign(database, ref, "read", (revision) => revision);
}

/** All that a running table needs, and the revision it was read at. */
export function loadGameState(
  database: Database,
  ref: CampaignRef,
): { revision: number; state: GameState } {
  const { campaignId, ownerId } = ref;
  return inCampaign(database, ref, "read", (revision) => {
    const readAll = <Kind extends EntityKind>(kind: Kind) =>
      selectRows(database, TABLES[kind], campaignId).map((row) =>
        readRow(TABLES[kind].name, TABLES[kind].schema, row),
      );
    const session = readSession(database, campaignId);
    const { sceneId } = session;
    const others = database
      .prepare<[string, string], Row>(
        "SELECT id, data FROM campaigns WHERE owner_id = ? AND id <> ? ORDER BY rowid",
      )
      .all(ownerId, campaignId);
    // One of them that cannot be read must not block this one: only its tips are missing.
    const { entities } = readRows(TABLE, campaignSchema, others);
    return {
      revision,
      state: {
        campaign: readCampaign(database, campaignId),
        otherGeneralTips: entities.flatMap(({ tips }) =>
          tips.filter(({ scope }) => scope === "general"),
        ),
        session,
        scene: sceneId === undefined ? undefined : readOne(database, campaignId, "scenes", sceneId),
        tokens: readAll("tokens"),
        creatures: readAll("creatures"),
        exploration:
          sceneId === undefined
            ? undefined
            : readOne(database, campaignId, "explorations", sceneId),
      },
    };
  });
}

export function readEntity<Kind extends EntityKind>(
  database: Database,
  ref: CampaignRef,
  kind: Kind,
  id: string,
): CampaignEntities[Kind] | undefined {
  return inCampaign(database, ref, "read", () => readOne(database, ref.campaignId, kind, id));
}

export function listEntities<Kind extends EntityKind>(
  database: Database,
  ref: CampaignRef,
  kind: Kind,
): Listing<CampaignEntities[Kind]> {
  const { name, schema } = TABLES[kind];
  return inCampaign(database, ref, "read", () =>
    readRows(name, schema, selectRows(database, TABLES[kind], ref.campaignId)),
  );
}

function readOne<Kind extends EntityKind>(
  database: Database,
  campaignId: string,
  kind: Kind,
  id: string,
): CampaignEntities[Kind] | undefined {
  const row = selectRow(database, TABLES[kind], campaignId, id);
  return row && readRow(TABLES[kind].name, TABLES[kind].schema, row);
}

/** Like the functions of `entities.ts`, for a campaign already checked by `inCampaign`. */
export function readCampaign(database: Database, campaignId: string): Campaign {
  const row = database
    .prepare<[string], Row>("SELECT id, data FROM campaigns WHERE id = ?")
    .get(campaignId);
  if (!row) throw new StorageError("not_found", `Campaign ${campaignId} does not exist`);
  return readRow(TABLE, campaignSchema, row);
}

export function replaceCampaign(database: Database, ref: CampaignRef, input: Campaign): Campaign {
  const campaign = validate(TABLE, campaignSchema, input);
  if (campaign.id !== ref.campaignId || campaign.ownerId !== ref.ownerId) {
    const message = `Campaign ${ref.campaignId} cannot change its id or its owner`;
    throw new StorageError("broken_reference", message);
  }
  database
    .prepare("UPDATE campaigns SET data = ? WHERE id = ?")
    .run(JSON.stringify(campaign), campaign.id);
  return campaign;
}
