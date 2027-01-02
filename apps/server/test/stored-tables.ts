import { writeFileSync } from "node:fs";
import path from "node:path";
import { tableStateSchema, type TableState } from "@lucerna/schema";
import { IMAGES, tableState } from "../../../packages/table/test/fixtures.ts";
import type { Database } from "../src/database.ts";
import { openImageFolder } from "../src/images/files.ts";
import {
  createCampaign,
  createImage,
  createLogin,
  createUser,
  saveChanges,
  type CampaignRef,
} from "../src/storage/index.ts";

// Without Vitest, because `table-server.ts` is a program.

const OWN_IDS =
  /"(c1|u1|ss1|s\d|t\d|t-[a-z\d-]+|hero|guard|boss|mt1|map-[a-z\d]+|look-\d|curtain)"(?!:)/g;

/** The table of the fixtures, with other ids. */
export function otherState(prefix: string): TableState {
  const json = JSON.stringify(tableState()).replace(OWN_IDS, `"${prefix}$1"`);
  return tableStateSchema.parse(JSON.parse(json));
}

export const refOf = ({ campaign }: TableState): CampaignRef => ({
  ownerId: campaign.ownerId,
  campaignId: campaign.id,
});

/** Stores the whole table, with its owner, its images and its link, and signs the owner in. Returns the cookie. */
export function storeTable(database: Database, state: TableState, imagePrefix = ""): string {
  const ref = refOf(state);
  const { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations } = state;
  const { ownerId: id } = ref;
  createUser(database, { id, name: id, role: "gm", disabled: false, passwordHash: "none" });
  const empty = { ...session, initiative: [], knownCreatureIds: [] };
  for (const key of ["sceneId", "framing", "turn"] as const) delete empty[key];
  createCampaign(database, { ...campaign, tips: [] }, empty);
  for (const [name, size] of Object.entries(IMAGES)) {
    const file = { kind: "map", format: "jpeg", name: "", bytes: 1 } as const;
    const image = { id: imagePrefix + name, campaignId: campaign.id, ...file, ...size };
    createImage(database, ref, image);
  }
  const all = { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations };
  saveChanges(database, ref, 0, all);
  database
    .prepare("INSERT INTO players_links (campaign_id, id, key) VALUES (?, ?, ?)")
    .run(ref.campaignId, `link-of-${id}`, `players-of-${id}`);
  return `lucerna_session=${createLogin(database, id)}`;
}

/** Files for the images of `storeTable`. What is in each one names it. */
export function storeFiles(dataDir: string, prefix = ""): void {
  const folder = openImageFolder(dataDir);
  for (const name of Object.keys(IMAGES)) {
    writeFileSync(path.join(folder, prefix + name), `image ${prefix}${name}`);
  }
}

/** The key of the players' screen of Ada's campaign, and that of Bob's. Those of the server are random. */
export const PLAYERS_KEY = "players-of-u1";
export const BOB_PLAYERS_KEY = "players-of-bob-u1";
