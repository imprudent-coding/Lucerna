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
];
