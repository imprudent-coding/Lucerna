import {
  creatureSchema,
  explorationSchema,
  monsterTemplateSchema,
  parseEntity,
  sceneSchema,
  sessionSchema,
  tokenSchema,
  type Creature,
  type Exploration,
  type MonsterTemplate,
  type Scene,
  type Session,
  type Token,
} from "@lucerna/schema";
import type { Database } from "../database.ts";
import { log } from "../log.ts";
import { explainConstraints, StorageError } from "./errors.ts";

type Schema<Entity> = Parameters<typeof parseEntity<Entity>>[0];

/** A table with the entity as JSON in `data`, and its id in the column `key`. */
interface TableName {
  name: string;
  key: string;
}
export interface Table<Entity> extends TableName {
  schema: Schema<Entity>;
  idOf: (entity: Entity) => string;
}

const byId = { key: "id", idOf: ({ id }: { id: string }) => id };

/** The entities of a campaign that there can be many of. */
export interface CampaignEntities {
  scenes: Scene;
  creatures: Creature;
  monsterTemplates: MonsterTemplate;
  tokens: Token;
  /** Their id is the one of the scene. */
  explorations: Exploration;
}
export type EntityKind = keyof CampaignEntities;

export const TABLES: { readonly [Kind in EntityKind]: Table<CampaignEntities[Kind]> } = {
  scenes: { ...byId, name: "scenes", schema: sceneSchema },
  creatures: { ...byId, name: "creatures", schema: creatureSchema },
  monsterTemplates: { ...byId, name: "monster_templates", schema: monsterTemplateSchema },
  tokens: { ...byId, name: "tokens", schema: tokenSchema },
  explorations: {
    name: "explorations",
    key: "scene_id",
    schema: explorationSchema,
    idOf: ({ sceneId }) => sceneId,
  },
};

export const SESSIONS: Table<Session> = { ...byId, name: "sessions", schema: sessionSchema };

export interface Row {
  id: string;
  data: string;
}

/** What could be read, and the ids of what could not. */
export interface Listing<Entity> {
  entities: Entity[];
  unreadable: string[];
}

/** The entity of a row. Fails, and logs why, if it does not follow the schema. */
export function readRow<Entity>(table: string, schema: Schema<Entity>, row: Row): Entity {
  let problems: string;
  try {
    const result = parseEntity(schema, JSON.parse(row.data));
    if (result.ok) return result.entity;
    problems = describeErrors(result.errors);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    problems = "not JSON";
  }
  log.error("A stored entity is not valid", { table, id: row.id, problems });
  throw new StorageError("unreadable_entity", `${table} ${row.id} is not valid: ${problems}`);
}

/** For lists where one bad entity must not hide the others. */
export function readRows<Entity>(
  table: string,
  schema: Schema<Entity>,
  rows: readonly Row[],
): Listing<Entity> {
  const listing: Listing<Entity> = { entities: [], unreadable: [] };
  for (const row of rows) {
    try {
      listing.entities.push(readRow(table, schema, row));
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      listing.unreadable.push(row.id);
    }
  }
  return listing;
}

/** The entity as it will be read: with the defaults, and without what the schema trims. */
export function validate<Entity>(table: string, schema: Schema<Entity>, entity: Entity): Entity {
  const result = parseEntity(schema, entity);
  if (result.ok) return result.entity;
  throw new StorageError("invalid_entity", `${table}: ${describeErrors(result.errors)}`);
}

/** Codes and places only: the parameters can contain what the user wrote. */
function describeErrors(errors: readonly { code: string; path: (string | number)[] }[]): string {
  const list = errors.slice(0, 5).map(({ code, path }) => `${code} at /${path.join("/")}`);
  return errors.length > list.length ? `${list.join(", ")}, ...` : list.join(", ");
}

// The functions below trust the campaign id: only `inCampaign` gives it to them.

export function selectRow(
  database: Database,
  table: TableName,
  campaignId: string,
  id: string,
): Row | undefined {
  return database
    .prepare<unknown[], Row>(
      `SELECT ${table.key} AS id, data FROM ${table.name} WHERE campaign_id = ? AND ${table.key} = ?`,
    )
    .get(campaignId, id);
}

/** In the order in which they were created. */
export function selectRows(database: Database, table: TableName, campaignId: string): Row[] {
  return database
    .prepare<unknown[], Row>(
      `SELECT ${table.key} AS id, data FROM ${table.name} WHERE campaign_id = ? ORDER BY rowid`,
    )
    .all(campaignId);
}

export function readSession(database: Database, campaignId: string): Session {
  const [row] = selectRows(database, SESSIONS, campaignId);
  if (!row) throw new StorageError("not_found", `Campaign ${campaignId} has no session`);
  return readRow(SESSIONS.name, SESSIONS.schema, row);
}

/** Creates the entity or replaces the one with its id, and returns it as stored. */
export function putEntity<Entity>(
  database: Database,
  table: Table<Entity>,
  campaignId: string,
  input: Entity,
): Entity {
  const entity = validate(table.name, table.schema, input);
  const id = table.idOf(entity);
  explainConstraints(`${table.name} ${id}`, () =>
    database
      .prepare(
        `INSERT INTO ${table.name} (campaign_id, ${table.key}, data) VALUES (?, ?, ?)
         ON CONFLICT (campaign_id, ${table.key}) DO UPDATE SET data = excluded.data`,
      )
      .run(campaignId, id, JSON.stringify(entity)),
  );
  return entity;
}

export function deleteEntity(
  database: Database,
  table: TableName,
  campaignId: string,
  id: string,
): void {
  const { changes } = database
    .prepare(`DELETE FROM ${table.name} WHERE campaign_id = ? AND ${table.key} = ?`)
    .run(campaignId, id);
  if (changes === 0) throw new StorageError("not_found", `${table.name} ${id} does not exist`);
}
