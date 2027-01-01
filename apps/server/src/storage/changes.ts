import type { Campaign, Scene, Session } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { inCampaign, readCampaign, replaceCampaign, type CampaignRef } from "./campaigns.ts";
import {
  deleteEntity,
  putEntity,
  readRow,
  readSession,
  SESSIONS,
  TABLES,
  type CampaignEntities,
  type EntityKind,
  type Row,
} from "./entities.ts";
import { StorageError } from "./errors.ts";
import {
  checkReferences,
  removeFromCampaign,
  removeFromScene,
  removeFromSession,
  type Gone,
} from "./references.ts";

type Lists = { [Kind in EntityKind]: CampaignEntities[Kind][] };
type Ids = { [Kind in EntityKind]: string[] };

/** What one command changes. Each entity is whole, and replaces the one with its id if there is one. */
export interface Changes extends Partial<Lists> {
  campaign?: Campaign;
  session?: Session;
  /** Ids. Those of `explorations` are ids of scenes. */
  deleted?: Partial<Ids>;
}

/** All that changed, with the consequences of what was deleted. */
export interface SavedChanges extends Lists {
  campaign: Campaign | undefined;
  session: Session | undefined;
  deleted: Ids;
}

/**
 * Saves all the changes or none, in one transaction. `baseRevision` is the revision they were
 * computed from: if the campaign has another one, it fails with `stale` and the caller must load
 * the campaign again.
 *
 * Deleting a scene or a creature also deletes its tokens and explored areas, and removes it from
 * the session, the tips and the effects.
 */
export function saveChanges(
  database: Database,
  ref: CampaignRef,
  baseRevision: number,
  changes: Changes,
): { revision: number; changes: SavedChanges } {
  const { campaignId } = ref;
  return inCampaign(database, ref, "write", (current) => {
    if (current !== baseRevision) {
      const message = `Campaign ${campaignId} is at revision ${current}, not ${baseRevision}`;
      throw new StorageError("stale", message);
    }
    const put = <Kind extends EntityKind>(kind: Kind) => {
      const entities = (changes[kind] ?? []) as CampaignEntities[Kind][];
      return entities.map((entity) => putEntity(database, TABLES[kind], campaignId, entity));
    };
    // What others refer to comes first.
    const saved: SavedChanges = {
      campaign: changes.campaign && replaceCampaign(database, ref, changes.campaign),
      scenes: put("scenes"),
      creatures: put("creatures"),
      monsterTemplates: put("monsterTemplates"),
      tokens: put("tokens"),
      explorations: put("explorations"),
      session: changes.session && putEntity(database, SESSIONS, campaignId, changes.session),
      deleted: { scenes: [], creatures: [], monsterTemplates: [], tokens: [], explorations: [] },
    };
    if (changes.deleted) deleteAll(database, ref, changes.deleted, saved);
    checkReferences(database, campaignId, saved);

    const revision = current + 1;
    database.prepare("UPDATE campaigns SET revision = ? WHERE id = ?").run(revision, campaignId);
    return { revision, changes: saved };
  });
}

/** Deletes the entities with what depends on them, and adds to `saved` all that this changed. */
function deleteAll(
  database: Database,
  ref: CampaignRef,
  ids: Partial<Ids>,
  saved: SavedChanges,
): void {
  const { campaignId } = ref;
  const gone: Gone = { scenes: new Set(ids.scenes), creatures: new Set(ids.creatures) };
  const scenes = JSON.stringify([...gone.scenes]);
  const creatures = JSON.stringify([...gone.creatures]);
  const select = (sql: string, ...parameters: string[]) =>
    database.prepare<string[], Row>(sql).all(campaignId, ...parameters);

  const tokens = select(
    `SELECT id, data FROM tokens WHERE campaign_id = ?
     AND (scene_id IN (SELECT value FROM json_each(?)) OR creature_id IN (SELECT value FROM json_each(?)))`,
    scenes,
    creatures,
  );
  const explorations = select(
    `SELECT scene_id AS id, data FROM explorations WHERE campaign_id = ?
     AND scene_id IN (SELECT value FROM json_each(?))`,
    scenes,
  );

  if (gone.scenes.size > 0 || gone.creatures.size > 0) {
    const session = readSession(database, campaignId);
    const newSession = removeFromSession(session, gone);
    if (newSession !== session) {
      saved.session = putEntity(database, SESSIONS, campaignId, newSession);
    }
    const campaign = readCampaign(database, campaignId);
    const newCampaign = removeFromCampaign(campaign, gone);
    if (newCampaign !== campaign) saved.campaign = replaceCampaign(database, ref, newCampaign);

    const changedScenes = select(
      `SELECT id, data FROM scenes WHERE campaign_id = ? AND EXISTS (
         SELECT 1 FROM json_each(scenes.data, '$.effects') AS effect
         WHERE effect.value ->> '$.attachedCreatureId' IN (SELECT value FROM json_each(?)))`,
      creatures,
    ).map((row): Scene => {
      const scene = removeFromScene(readRow("scenes", TABLES.scenes.schema, row), gone);
      return putEntity(database, TABLES.scenes, campaignId, scene);
    });
    const changedIds = new Set(changedScenes.map(({ id }) => id));
    saved.scenes = [...saved.scenes.filter(({ id }) => !changedIds.has(id)), ...changedScenes];
  }

  const unique = (own: string[] | undefined, rows: Row[] = []) => [
    ...new Set([...(own ?? []), ...rows.map(({ id }) => id)]),
  ];
  saved.deleted = {
    scenes: unique(ids.scenes),
    creatures: unique(ids.creatures),
    monsterTemplates: unique(ids.monsterTemplates),
    tokens: unique(ids.tokens, tokens),
    explorations: unique(ids.explorations, explorations),
  };
  // What depends on others comes first, so that each one is still there when its turn comes.
  for (const kind of [
    "tokens",
    "explorations",
    "monsterTemplates",
    "creatures",
    "scenes",
  ] as const) {
    for (const id of saved.deleted[kind]) deleteEntity(database, TABLES[kind], campaignId, id);
  }

  // Something both saved and deleted in the same command is deleted.
  const isGone = (kind: EntityKind, id: string) => saved.deleted[kind].includes(id);
  saved.scenes = saved.scenes.filter(({ id }) => !isGone("scenes", id));
  saved.creatures = saved.creatures.filter(({ id }) => !isGone("creatures", id));
  saved.monsterTemplates = saved.monsterTemplates.filter(
    ({ id }) => !isGone("monsterTemplates", id),
  );
  saved.tokens = saved.tokens.filter(({ id }) => !isGone("tokens", id));
  saved.explorations = saved.explorations.filter(({ sceneId }) => !isGone("explorations", sceneId));
}
