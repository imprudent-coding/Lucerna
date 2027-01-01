import { tableStateSchema, type TableState } from "@lucerna/schema";
import { IMAGES, tableState } from "../../../packages/table/test/fixtures.ts";
import type { Database } from "../src/database.ts";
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

/** Stores the whole table, with its owner and its images, and signs the owner in. Returns the cookie. */
export function storeTable(database: Database, state: TableState, imagePrefix = ""): string {
  const ref = refOf(state);
  const { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations } = state;
  const { ownerId: id } = ref;
  createUser(database, { id, name: id, role: "gm", disabled: false, passwordHash: "none" });
  const empty = { ...session, initiative: [] };
  for (const key of ["sceneId", "framing", "turn"] as const) delete empty[key];
  createCampaign(database, { ...campaign, tips: [] }, empty);
  for (const [name, size] of Object.entries(IMAGES)) {
    const file = { kind: "map", format: "jpeg", name: "", bytes: 1 } as const;
    const image = { id: imagePrefix + name, campaignId: campaign.id, ...file, ...size };
    createImage(database, ref, image);
  }
  const all = { campaign, session, scenes, creatures, monsterTemplates, tokens, explorations };
  saveChanges(database, ref, 0, all);
  return `lucerna_session=${createLogin(database, id)}`;
}

/** The key that the tests use for the players' screen of Ada's campaign. */
export const PLAYERS_KEY = "ada-players";
