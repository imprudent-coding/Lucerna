import {
  campaignSchema,
  type Campaign,
  type GameState,
  type Session,
  type TableState,
  type Tip,
} from "@lucerna/schema";
import { summarizeStep } from "@lucerna/table";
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
import { readLastSteps } from "./undo-steps.ts";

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

/** Another campaign of the same owner whose state changed too, with its new revision. */
export interface OtherCampaign {
  campaignId: string;
  revision: number;
}

/**
 * The general tips that the other campaigns of the owner get from this one: none if it does not exist
 * or cannot be read.
 */
export function readGeneralTips(database: Database, campaignId: string): Tip[] {
  const rows = database
    .prepare<[string], Row>("SELECT id, data FROM campaigns WHERE id = ?")
    .all(campaignId);
  return generalTips(readRows(TABLE, campaignSchema, rows).entities);
}

function generalTips(campaigns: readonly Campaign[]): Tip[] {
  return campaigns.flatMap(({ tips }) => tips.filter(({ scope }) => scope === "general"));
}

/**
 * Raises the revision of the other campaigns of the owner if the general tips of this one are no
 * longer those of `before`, because they are in the state of all of them.
 */
export function updateOthers(
  database: Database,
  { ownerId, campaignId }: CampaignRef,
  before: readonly Tip[],
): OtherCampaign[] {
  const after = readGeneralTips(database, campaignId);
  if (JSON.stringify(after) === JSON.stringify(before)) return [];
  return database
    .prepare<[string, string], OtherCampaign>(
      `UPDATE campaigns SET revision = revision + 1
       WHERE owner_id = ? AND id <> ?
       RETURNING id AS campaignId, revision`,
    )
    .all(ownerId, campaignId);
}

/**
 * A campaign has one session from the start, so that its table can always be loaded. General tips
 * in it also change the other campaigns of the owner.
 */
export function createCampaign(
  database: Database,
  input: Campaign,
  session: Session,
): { campaign: Campaign; otherCampaigns: OtherCampaign[] } {
  const campaign = validate(TABLE, campaignSchema, input);
  return database
    .transaction(() => {
      explainConstraints(`Campaign ${campaign.id}`, () =>
        database
          .prepare("INSERT INTO campaigns (id, data) VALUES (?, ?)")
          .run(campaign.id, JSON.stringify(campaign)),
      );
      const stored = putEntity(database, SESSIONS, campaign.id, session);
      checkReferences(database, campaign.id, { campaign, session: stored, scenes: [] });
      const ref = { ownerId: campaign.ownerId, campaignId: campaign.id };
      return { campaign, otherCampaigns: updateOthers(database, ref, []) };
    })
    .immediate();
}

export function listCampaigns(database: Database, ownerId: string): Listing<Campaign> {
  const rows = database
    .prepare<[string], Row>("SELECT id, data FROM campaigns WHERE owner_id = ? ORDER BY rowid")
    .all(ownerId);
  return readRows(TABLE, campaignSchema, rows);
}

/**
 * With all that belongs to it. Returns the other campaigns of the owner that change, because they
 * lose its general tips, and the ids of its images, whose files the caller must delete.
 */
export function deleteCampaign(
  database: Database,
  ref: CampaignRef,
): { otherCampaigns: OtherCampaign[]; imageIds: string[] } {
  return inCampaign(database, ref, "write", () => {
    const tips = readGeneralTips(database, ref.campaignId);
    const imageIds = database
      .prepare<[string], string>("SELECT id FROM images WHERE campaign_id = ?")
      .pluck()
      .all(ref.campaignId);
    database.prepare("DELETE FROM campaigns WHERE id = ?").run(ref.campaignId);
    return { otherCampaigns: updateOthers(database, ref, tips), imageIds };
  });
}

/**
 * It grows by one with each saved change of the campaign, or of the general tips of another one of
 * the same owner.
 */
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
        otherGeneralTips: generalTips(entities),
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

/** The whole running table with its revision, in one transaction. Fails if anything cannot be read. */
export function loadTableState(
  database: Database,
  ref: CampaignRef,
): { revision: number; state: TableState } {
  return inCampaign(database, ref, "read", () => {
    const { revision, state } = loadGameState(database, ref);
    const readAll = <Kind extends EntityKind>(kind: Kind) =>
      selectRows(database, TABLES[kind], ref.campaignId).map((row) =>
        readRow(TABLES[kind].name, TABLES[kind].schema, row),
      );
    const scenes = readAll("scenes");
    const explorations = readAll("explorations");
    const [step] = readLastSteps(database, ref, 1);
    const { sceneId: shown } = state.session;
    return {
      revision,
      state: {
        ...state,
        scenes,
        explorations,
        ...(step && { lastStep: summarizeStep(step) }),
        monsterTemplates: readAll("monsterTemplates"),
        // The same objects as in the lists, as `applyCommand` keeps them.
        scene: scenes.find(({ id }) => id === shown),
        exploration: explorations.find(({ sceneId }) => sceneId === shown),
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
