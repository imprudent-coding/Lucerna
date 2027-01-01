import { userSchema, type User } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { readRow, readRows, validate, type Listing, type Row } from "./entities.ts";
import { explainConstraints, StorageError } from "./errors.ts";

const TABLE = "users";

/**
 * Two names with the same key look the same, or differ only by case. Upper case first, because it
 * also joins letters such as `ß` and `ss`.
 */
function nameKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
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

/** Fails with `already_exists` if the new name is taken. */
export function updateUser(database: Database, input: User): User {
  const user = validate(TABLE, userSchema, input);
  const { changes } = explainConstraints(`The name of user ${user.id}`, () =>
    database
      .prepare("UPDATE users SET name_key = ?, data = ? WHERE id = ?")
      .run(nameKey(user.name), JSON.stringify(user), user.id),
  );
  if (changes === 0) throw new StorageError("not_found", `User ${user.id} does not exist`);
  return user;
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
