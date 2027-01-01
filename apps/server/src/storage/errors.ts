import BetterSqlite3 from "better-sqlite3";

export type StorageErrorCode =
  /** It does not exist, or belongs to another owner or campaign. */
  | "not_found"
  /** The id or the name of the user is taken. */
  | "already_exists"
  /** It refers to something that is missing or belongs to another campaign. */
  | "broken_reference"
  /** Someone else saved after the revision that the changes start from. */
  | "stale"
  /** What the caller wants to save does not follow its schema. */
  | "invalid_entity"
  /** What is in the database does not follow its schema. The log has the details. */
  | "unreadable_entity";

/**
 * Whoever calls the storage answers it with an error and goes on: the data is as it was before. Locks
 * and disks that fail are not among these: they throw the `SqliteError` of the library.
 */
export class StorageError extends Error {
  readonly code: StorageErrorCode;

  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "StorageError";
    this.code = code;
  }
}

/** Runs one statement that writes `what`, and explains the constraint that it violates, if any. */
export function explainConstraints<Result>(what: string, write: () => Result): Result {
  try {
    return write();
  } catch (error) {
    if (!(error instanceof BetterSqlite3.SqliteError)) throw error;
    if (/^SQLITE_CONSTRAINT_(PRIMARYKEY|UNIQUE)$/.test(error.code)) {
      throw new StorageError("already_exists", `${what} already exists`, error);
    }
    if (error.code.startsWith("SQLITE_CONSTRAINT")) {
      const message = `${what} refers to something missing or of another campaign`;
      throw new StorageError("broken_reference", message, error);
    }
    throw error;
  }
}
