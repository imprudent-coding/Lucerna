import { userSchema, type User } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { readRow, readRows, validate, type Listing, type Row } from "./entities.ts";
import { explainConstraints, StorageError } from "./errors.ts";

const TABLE = "users";

/**
 * Two names with the same key look the same, or differ only by case. Upper case joins letters such
 * as `ß` and `ss`, and the lower case before it does the same for the capital `ẞ`.
 */
export function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .toLowerCase()
    .toUpperCase()
    .toLowerCase()
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

/** Fails with `already_exists` if the name is taken. */
export function createUser(database: Database, input: User): User {
  const user = validate(TABLE, userSchema, input);
  explainConstraints(`User ${user.id}, or its name,`, () =>
    database
      .prepare("INSERT INTO users (id, name_key, data) VALUES (?, ?, ?)")
      .run(user.id, nameKey(user.name), JSON.stringify(user)),
  );
  return user;
}

/**
 * Replaces the user with what `change` makes of it. The function runs inside the transaction and
 * cannot wait for anything: compute a password hash before the call. Fails with `not_found`, or with
 * `already_exists` if the new name is taken.
 */
export function updateUser(database: Database, id: string, change: (user: User) => User): User {
  return database
    .transaction(() => {
      const current = readUser(database, id);
      if (!current) throw new StorageError("not_found", `User ${id} does not exist`);
      const user = validate(TABLE, userSchema, change(current));
      explainConstraints(`User ${id}, with its new name or id,`, () =>
        database
          .prepare("UPDATE users SET name_key = ?, data = ? WHERE id = ?")
          .run(nameKey(user.name), JSON.stringify(user), id),
      );
      return user;
    })
    .immediate();
}

export function readUser(database: Database, id: string): User | undefined {
  const row = database.prepare<[string], Row>("SELECT id, data FROM users WHERE id = ?").get(id);
  return row && readRow(TABLE, userSchema, row);
}

/** Finds the name whatever its case and its Unicode form. */
export function findUserByName(database: Database, name: string): User | undefined {
  const row = database
    .prepare<[string], Row>("SELECT id, data FROM users WHERE name_key = ?")
    .get(nameKey(name));
  return row && readRow(TABLE, userSchema, row);
}

export function listUsers(database: Database): Listing<User> {
  const rows = database.prepare<[], Row>("SELECT id, data FROM users ORDER BY name_key").all();
  return readRows(TABLE, userSchema, rows);
}

/**
 * Creates the first administrator, or returns nothing if there is one. Two requests at the same time
 * cannot both succeed.
 */
export function createFirstAdministrator(
  database: Database,
  input: Omit<User, "role" | "disabled">,
): User | undefined {
  return database
    .transaction(() => {
      if (hasAdministrator(database)) return undefined;
      return createUser(database, { ...input, role: "administrator", disabled: false });
    })
    .immediate();
}

/** A damaged user could be the administrator, so it counts as one. */
export function hasAdministrator(database: Database): boolean {
  const row = database
    .prepare(
      `SELECT 1 FROM users
       WHERE CASE WHEN json_valid(data) THEN ifnull(data ->> '$.role', '') ELSE '' END
         NOT IN ('gm', 'player')`,
    )
    .get();
  return row !== undefined;
}
