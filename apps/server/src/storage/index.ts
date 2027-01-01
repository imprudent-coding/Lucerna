/**
 * The only way to the data of users and campaigns: no other module writes SQL for them.
 *
 * All these functions fail with a `StorageError` for the reasons in its codes. A database locked by
 * another process for more than 5 seconds and a disk that fails or is full give the `SqliteError` of
 * the library instead: callers must answer that too, with an internal error.
 */
export { StorageError, type StorageErrorCode } from "./errors.ts";
export type { CampaignEntities, EntityKind, Listing } from "./entities.ts";
export {
  createFirstAdministrator,
  createUser,
  findUserByName,
  hasAdministrator,
  listUsers,
  nameKey,
  readUser,
  updateUser,
} from "./users.ts";
export {
  createLogin,
  endLogin,
  endLoginsOf,
  findLogin,
  LOGIN_DURATION_MS,
  readServerKey,
  type Login,
} from "./logins.ts";
export {
  createCampaign,
  deleteCampaign,
  listCampaigns,
  listEntities,
  loadGameState,
  loadTableState,
  readEntity,
  readRevision,
  type CampaignRef,
  type OtherCampaign,
} from "./campaigns.ts";
export { createImage, findImage, listImageIds, releaseUnusedImages } from "./images.ts";
export {
  createPlayersLink,
  deletePlayersLink,
  findPlayersLink,
  findPlayersLinkById,
  readPlayersLink,
  type OpenPlayersLink,
} from "./players-links.ts";
export { changeCampaign, saveChanges, type Changes, type SavedChanges } from "./changes.ts";
