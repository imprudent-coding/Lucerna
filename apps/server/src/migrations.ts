export interface Migration {
  name: string;
  sql: string;
}

/**
 * The migration at index 0 brings the database to version 1, and so on. Add new ones at the end and
 * never change, move or remove one that was released: databases that already ran it would differ.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    name: "installation",
    sql: `
      CREATE TABLE installation (
        only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
        id TEXT NOT NULL,
        created_at TEXT NOT NULL
      ) STRICT;
      INSERT INTO installation (only_row, id, created_at)
      VALUES (1, lower(hex(randomblob(16))), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
    `,
  },
  {
    // See docs/decisions/0012-storage.md. The columns read from `data` cannot disagree with it, and
    // `campaign_id` in every reference keeps the campaigns apart.
    name: "campaign_data",
    sql: `
      CREATE TABLE users (
        id TEXT NOT NULL PRIMARY KEY,
        name_key TEXT NOT NULL UNIQUE,
        data TEXT NOT NULL,
        CHECK (data ->> '$.id' IS id)
      ) STRICT;

      CREATE TABLE campaigns (
        id TEXT NOT NULL PRIMARY KEY,
        owner_id TEXT NOT NULL GENERATED ALWAYS AS (data ->> '$.ownerId') STORED REFERENCES users (id),
        revision INTEGER NOT NULL DEFAULT 0,
        data TEXT NOT NULL,
        CHECK (data ->> '$.id' IS id)
      ) STRICT;
      CREATE INDEX campaigns_by_owner ON campaigns (owner_id);

      CREATE TABLE scenes (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        CHECK (data ->> '$.id' IS id AND data ->> '$.campaignId' IS campaign_id)
      ) STRICT;

      CREATE TABLE creatures (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        CHECK (data ->> '$.id' IS id AND data ->> '$.campaignId' IS campaign_id)
      ) STRICT;

      CREATE TABLE monster_templates (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        CHECK (data ->> '$.id' IS id AND data ->> '$.campaignId' IS campaign_id)
      ) STRICT;

      CREATE TABLE tokens (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        scene_id TEXT NOT NULL GENERATED ALWAYS AS (data ->> '$.sceneId') STORED,
        creature_id TEXT NOT NULL GENERATED ALWAYS AS (data ->> '$.creatureId') STORED,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        FOREIGN KEY (campaign_id, scene_id) REFERENCES scenes (campaign_id, id) ON DELETE CASCADE,
        FOREIGN KEY (campaign_id, creature_id) REFERENCES creatures (campaign_id, id) ON DELETE CASCADE,
        CHECK (data ->> '$.id' IS id)
      ) STRICT;
      CREATE INDEX tokens_by_scene ON tokens (campaign_id, scene_id);
      CREATE INDEX tokens_by_creature ON tokens (campaign_id, creature_id);

      CREATE TABLE explorations (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        scene_id TEXT NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, scene_id),
        FOREIGN KEY (campaign_id, scene_id) REFERENCES scenes (campaign_id, id) ON DELETE CASCADE,
        CHECK (data ->> '$.sceneId' IS scene_id)
      ) STRICT;

      CREATE TABLE sessions (
        campaign_id TEXT NOT NULL UNIQUE REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        scene_id TEXT GENERATED ALWAYS AS (data ->> '$.sceneId') STORED,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        FOREIGN KEY (campaign_id, scene_id) REFERENCES scenes (campaign_id, id),
        CHECK (data ->> '$.id' IS id AND data ->> '$.campaignId' IS campaign_id)
      ) STRICT;
    `,
  },
  {
    // See docs/decisions/0015-accounts.md. `sessions` are those of the table, not these. Only the hash
    // of a token is stored. The key signs the cookies of the browsers that already signed in.
    name: "logins",
    sql: `
      CREATE TABLE logins (
        token_hash TEXT NOT NULL PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX logins_by_user ON logins (user_id);

      CREATE TABLE server_key (
        only_row INTEGER PRIMARY KEY CHECK (only_row = 1),
        key BLOB NOT NULL
      ) STRICT;
      INSERT INTO server_key (only_row, key) VALUES (1, randomblob(32));
    `,
  },
  {
    // See docs/decisions/0017-images.md. The id is also the name of the file. `unused_since` is when
    // nothing was found to refer to the image, in milliseconds, or null.
    name: "images",
    sql: `
      CREATE TABLE images (
        id TEXT NOT NULL PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        unused_since INTEGER,
        data TEXT NOT NULL,
        CHECK (data ->> '$.id' IS id AND data ->> '$.campaignId' IS campaign_id)
      ) STRICT;
      CREATE INDEX images_by_campaign ON images (campaign_id);
    `,
  },
  {
    // See docs/decisions/0019-players-link.md. Not in the data of the campaign, which the screens receive.
    name: "players_links",
    sql: `
      CREATE TABLE players_links (
        campaign_id TEXT NOT NULL PRIMARY KEY REFERENCES campaigns (id) ON DELETE CASCADE,
        id TEXT NOT NULL UNIQUE,
        key TEXT NOT NULL UNIQUE
      ) STRICT;
    `,
  },
  {
    // See docs/decisions/0015-accounts.md. The browsers that already signed in with an account, by the
    // hash of their token. Before, a signature with the key of the server was enough.
    name: "devices",
    sql: `
      CREATE TABLE devices (
        order_used INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE
      ) STRICT;
      CREATE INDEX devices_by_user ON devices (user_id);
      DROP TABLE server_key;
    `,
  },
  {
    // See docs/decisions/0027-vision-and-combat-contracts.md. What `undo` can take back, in the form of
    // `undoStepSchema`. The id is the revision that the command made, so the last one is the largest.
    name: "undo_steps",
    sql: `
      CREATE TABLE undo_steps (
        campaign_id TEXT NOT NULL REFERENCES campaigns (id) ON DELETE CASCADE,
        id INTEGER NOT NULL,
        data TEXT NOT NULL,
        PRIMARY KEY (campaign_id, id),
        CHECK (data ->> '$.id' IS id)
      ) STRICT;
    `,
  },
];
