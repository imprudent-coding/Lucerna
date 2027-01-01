import { imageSchema, type Image } from "@lucerna/schema";
import type { Database } from "../database.ts";
import { inCampaign, type CampaignRef } from "./campaigns.ts";
import { readRow, selectRow, validate } from "./entities.ts";
import { explainConstraints } from "./errors.ts";

const TABLE = { name: "images", key: "id" };

/** How long an image that nothing refers to is kept, so that an upload or an undo can still use it. */
export const UNUSED_IMAGE_MS = 24 * 60 * 60 * 1000;

/** Call it when the file is already in its place: a record without its file is a lost image. */
export function createImage(database: Database, ref: CampaignRef, input: Image): Image {
  const image = validate(TABLE.name, imageSchema, input);
  return inCampaign(database, ref, "write", () => {
    explainConstraints(`Image ${image.id}`, () =>
      database
        .prepare("INSERT INTO images (id, campaign_id, unused_since, data) VALUES (?, ?, ?, ?)")
        .run(image.id, ref.campaignId, Date.now(), JSON.stringify(image)),
    );
    return image;
  });
}

/**
 * Nothing if the image does not exist or belongs to another campaign. It is the `findImage` that
 * `applyCommand` needs: call it and `saveChanges` without waiting in between, or the image could be
 * deleted as unused in the meantime.
 */
export function findImage(database: Database, ref: CampaignRef, id: string): Image | undefined {
  return inCampaign(database, ref, "read", () => {
    const row = selectRow(database, TABLE, ref.campaignId, id);
    return row && readRow(TABLE.name, imageSchema, row);
  });
}

// The functions below are for the cleaning of the server, which has no owner.

/** Of every campaign. */
export function listImageIds(database: Database): Set<string> {
  return new Set(database.prepare<[], string>("SELECT id FROM images").pluck().all());
}

/** Everything of a campaign that can refer to an image, now or in the future. */
const REFERRING = `
  SELECT data FROM campaigns WHERE id = @id
  UNION ALL SELECT data FROM sessions WHERE campaign_id = @id
  UNION ALL SELECT data FROM scenes WHERE campaign_id = @id
  UNION ALL SELECT data FROM creatures WHERE campaign_id = @id
  UNION ALL SELECT data FROM monster_templates WHERE campaign_id = @id
  UNION ALL SELECT data FROM tokens WHERE campaign_id = @id`;

const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/**
 * Deletes the records of the images that were unused for a whole day, and returns their ids. An image is
 * used if its id is written anywhere in its campaign: this also holds for entities that are
 * damaged, and for fields added later.
 */
export function releaseUnusedImages(database: Database, now = Date.now()): string[] {
  const campaigns = database
    .prepare<[], string>("SELECT DISTINCT campaign_id FROM images")
    .pluck()
    .all();
  return campaigns.flatMap((campaignId) =>
    database
      .transaction(() => {
        const used = new Set<string>();
        const texts = database.prepare<[{ id: string }], string>(REFERRING).pluck();
        for (const text of texts.iterate({ id: campaignId })) {
          for (const [id] of text.matchAll(UUID)) used.add(id);
        }
        const mark = database.prepare("UPDATE images SET unused_since = ? WHERE id = ?");
        const remove = database.prepare("DELETE FROM images WHERE id = ?");
        const images = database
          .prepare<[string], { id: string; since: number | null }>(
            "SELECT id, unused_since AS since FROM images WHERE campaign_id = ?",
          )
          .all(campaignId);
        return images.flatMap(({ id, since }) => {
          if (used.has(id)) {
            if (since !== null) mark.run(null, id);
          } else if (since === null) mark.run(now, id);
          else if (now - since >= UNUSED_IMAGE_MS) {
            remove.run(id);
            return [id];
          }
          return [];
        });
      })
      .immediate(),
  );
}
