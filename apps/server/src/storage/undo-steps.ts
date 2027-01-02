import { MAX_UNDO_LENGTH, MAX_UNDO_STEPS, undoStepSchema, type UndoStep } from "@lucerna/schema";
import type { HistoryChange } from "@lucerna/table";
import type { Database } from "../database.ts";
import { inCampaign, type CampaignRef } from "./campaigns.ts";
import { readRow, validate, type Row } from "./entities.ts";
import { StorageError } from "./errors.ts";

const TABLE = "undo_steps";

/** The last steps that were not undone, from the newest. One that cannot be read ends the history. */
export function readLastSteps(database: Database, ref: CampaignRef, count: number): UndoStep[] {
  return inCampaign(database, ref, "read", () => readSteps(database, ref.campaignId, count).steps);
}

function readSteps(
  database: Database,
  campaignId: string,
  count: number,
): { steps: UndoStep[]; unreadableId?: string } {
  const rows = database
    .prepare<[string, number], Row>(
      `SELECT CAST(id AS TEXT) AS id, data FROM undo_steps WHERE campaign_id = ?
       ORDER BY undo_steps.id DESC LIMIT ?`,
    )
    .all(campaignId, count);
  const steps: UndoStep[] = [];
  for (const row of rows) {
    try {
      steps.push(readRow(TABLE, undoStepSchema, row));
    } catch (error) {
      if (!(error instanceof StorageError)) throw error;
      return { steps, unreadableId: row.id };
    }
  }
  return { steps };
}

/** If the last step cannot be read, undoing the older ones would start from the wrong place. */
function dropUnreadable(database: Database, campaignId: string): void {
  const { unreadableId } = readSteps(database, campaignId, 1);
  if (unreadableId === undefined) return;
  database
    .prepare("DELETE FROM undo_steps WHERE campaign_id = ? AND id <= ?")
    .run(campaignId, Number(unreadableId));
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
    return dropUnreadable(database, campaignId);
  }
  dropUnreadable(database, campaignId);
  const step = validate(TABLE, undoStepSchema, change.added);
  if (step.id !== revision) {
    throw new StorageError("invalid_entity", `${TABLE} ${step.id} is not of revision ${revision}`);
  }
  database
    .prepare("INSERT INTO undo_steps (campaign_id, id, data) VALUES (?, ?, ?)")
    .run(campaignId, step.id, JSON.stringify(step));
  database
    .prepare(
      `DELETE FROM undo_steps WHERE campaign_id = @campaignId AND id IN (
         SELECT id FROM (
           SELECT id, row_number() OVER newest AS place, sum(length(data)) OVER newest AS total
           FROM undo_steps WHERE campaign_id = @campaignId WINDOW newest AS (ORDER BY id DESC)
         ) WHERE place > @count OR (place > 1 AND total > @length)
       )`,
    )
    .run({ campaignId, count: MAX_UNDO_STEPS, length: MAX_UNDO_LENGTH });
}
