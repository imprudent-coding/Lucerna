/** The only way to the data of users and campaigns: no other module writes SQL for them. */
export { StorageError, type StorageErrorCode } from "./errors.ts";
export type { CampaignEntities, EntityKind, Listing } from "./entities.ts";
export { createUser, findUserByName, listUsers, readUser, updateUser } from "./users.ts";
export {
  createCampaign,
  deleteCampaign,
  listCampaigns,
  listEntities,
  loadGameState,
  readEntity,
  readRevision,
  type CampaignRef,
} from "./campaigns.ts";
export { saveChanges, type Changes, type SavedChanges } from "./changes.ts";
