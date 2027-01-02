import { MAX_UNDO_STEPS, undoStepSchema, type UndoStep } from "@lucerna/schema";
import type { HistoryChange } from "@lucerna/table";
import type { Database } from "../database.ts";
import { inCampaign, type CampaignRef } from "./campaigns.ts";
import { readRow, validate, type Row } from "./entities.ts";
import { StorageError } from "./errors.ts";

const TABLE = "undo_steps";

/** The last steps that were not undone, from the newest. */
export function readLastSteps(database: Database, ref: CampaignRef, count: number): UndoStep[] {
  return inCampaign(database, ref, "read", () =>
    database
      .prepare<[string, number], Row>(
        `SELECT CAST(id AS TEXT) AS id, data FROM undo_steps WHERE campaign_id = ?
         ORDER BY undo_steps.id DESC LIMIT ?`,
      )
      .all(ref.campaignId, count)
      .map((row) => readRow(TABLE, undoStepSchema, row)),
  );
}

/** Inside the transaction of the command, which makes this revision. */
export function changeHistory(
  database: Database,
  campaignId: string,
  revision: number,
  change: HistoryChange,
): void {
  if ("undoneId" in change) {
    const { changes } = database
      .prepare("DELETE FROM undo_steps WHERE campaign_id = ? AND id = ?")
      .run(campaignId, change.undoneId);
    if (changes === 0) {
      throw new StorageError("not_found", `${TABLE} ${change.undoneId} does not exist`);
    }
    return;
  }
  const step = validate(TABLE, undoStepSchema, change.added);
  if (step.id !== revision) {
    throw new StorageError("invalid_entity", `${TABLE} ${step.id} is not of revision ${revision}`);
  }
  database
    .prepare("INSERT INTO undo_steps (campaign_id, id, data) VALUES (?, ?, ?)")
    .run(campaignId, step.id, JSON.stringify(step));
  database
    .prepare(
      `DELETE FROM undo_steps WHERE campaign_id = @campaignId AND id NOT IN (
         SELECT id FROM undo_steps WHERE campaign_id = @campaignId ORDER BY id DESC LIMIT @count
       )`,
    )
    .run({ campaignId, count: MAX_UNDO_STEPS });
}
