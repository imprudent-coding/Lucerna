import { z } from "zod";
import { campaignSchema, distanceUnitSchema } from "./campaign.ts";
import { idSchema, languageSchema, nameSchema } from "./common.ts";
import type { SceneError } from "./errors.ts";
import { imageKindSchema, imageSchema } from "./image.ts";
import { MAX_PASSWORD_LENGTH, MAX_SETUP_CODE_LENGTH, MIN_PASSWORD_LENGTH } from "./limits.ts";
import { playersKeySchema } from "./opening.ts";
import { publicUserSchema, roleSchema } from "./user.ts";

// The bodies of the HTTP routes under /api, and their errors. The routes are in `apps/server`.

/**
 * Normalized, because keyboards can write the same letter in more than one way. To sign in there is
 * no minimum: raising it later must not lock anyone out.
 */
const passwordSchema = z.string().normalize("NFKC").max(MAX_PASSWORD_LENGTH);
const newPasswordSchema = z
  .string()
  .normalize("NFKC")
  .min(MIN_PASSWORD_LENGTH)
  .max(MAX_PASSWORD_LENGTH);

export const setupStatusSchema = z.strictObject({
  /** There is no administrator yet. */
  needed: z.boolean(),
  /** The server has a setup code. Without one, the administrator cannot be created. */
  configured: z.boolean(),
});
export type SetupStatus = z.infer<typeof setupStatusSchema>;

export const setupRequestSchema = z.strictObject({
  code: z.string().trim().max(MAX_SETUP_CODE_LENGTH),
  name: nameSchema,
  password: newPasswordSchema,
  language: languageSchema.exactOptional(),
});
export type SetupRequest = z.infer<typeof setupRequestSchema>;

export const loginRequestSchema = z.strictObject({ name: nameSchema, password: passwordSchema });
export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** Null to follow the browser again. */
export const changeOwnAccountRequestSchema = z.strictObject({
  language: languageSchema.nullable(),
});
export type ChangeOwnAccountRequest = z.infer<typeof changeOwnAccountRequestSchema>;

export const changeOwnPasswordRequestSchema = z.strictObject({
  currentPassword: passwordSchema,
  newPassword: newPasswordSchema,
});
export type ChangeOwnPasswordRequest = z.infer<typeof changeOwnPasswordRequestSchema>;

export const createUserRequestSchema = z.strictObject({
  name: nameSchema,
  password: newPasswordSchema,
  role: roleSchema,
});
export type CreateUserRequest = z.infer<typeof createUserRequestSchema>;

export const changeUserRequestSchema = z.strictObject({
  role: roleSchema.exactOptional(),
  disabled: z.boolean().exactOptional(),
});
export type ChangeUserRequest = z.infer<typeof changeUserRequestSchema>;

export const setPasswordRequestSchema = z.strictObject({ password: newPasswordSchema });
export type SetPasswordRequest = z.infer<typeof setPasswordRequestSchema>;

export const createCampaignRequestSchema = z.strictObject({
  name: nameSchema,
  /** Without it, the unit of the language of the user. */
  distanceUnit: distanceUnitSchema.exactOptional(),
});
export type CreateCampaignRequest = z.infer<typeof createCampaignRequestSchema>;

export const changeCampaignRequestSchema = z.strictObject({
  name: nameSchema.exactOptional(),
  distanceUnit: distanceUnitSchema.exactOptional(),
});
export type ChangeCampaignRequest = z.infer<typeof changeCampaignRequestSchema>;

export const userResponseSchema = z.strictObject({ user: publicUserSchema });
export type UserResponse = z.infer<typeof userResponseSchema>;

/** `unreadable` has the ids of those that are damaged in the database. */
export const usersResponseSchema = z.strictObject({
  users: z.array(publicUserSchema),
  unreadable: z.array(idSchema),
});
export type UsersResponse = z.infer<typeof usersResponseSchema>;

export const campaignSummarySchema = campaignSchema.pick({
  id: true,
  name: true,
  distanceUnit: true,
});
export type CampaignSummary = z.infer<typeof campaignSummarySchema>;

export const campaignResponseSchema = z.strictObject({ campaign: campaignSummarySchema });
export type CampaignResponse = z.infer<typeof campaignResponseSchema>;

export const campaignsResponseSchema = z.strictObject({
  campaigns: z.array(campaignSummarySchema),
  unreadable: z.array(idSchema),
});
export type CampaignsResponse = z.infer<typeof campaignsResponseSchema>;

/** For the owner of the campaign: the secret part of the link of its players' screen, or null without a link. */
export const playersLinkResponseSchema = z.strictObject({ key: playersKeySchema.nullable() });
export type PlayersLinkResponse = z.infer<typeof playersLinkResponseSchema>;

/** From a players' screen, before its socket. The answer has the cookie that opens its images. */
export const openPlayersScreenRequestSchema = z.strictObject({ key: playersKeySchema });
export type OpenPlayersScreenRequest = z.infer<typeof openPlayersScreenRequestSchema>;

/** `id` is in the address of the images. It is not secret, and does not open anything. */
export const playersScreenResponseSchema = z.strictObject({ id: idSchema });
export type PlayersScreenResponse = z.infer<typeof playersScreenResponseSchema>;

/** In the query of an upload, whose body is the file as it is. */
export const uploadImageQuerySchema = z.strictObject({
  kind: imageKindSchema,
  /** The name of the file. The server cleans it, so nothing is refused. */
  name: z.string().default(""),
});

export const imageResponseSchema = z.strictObject({ image: imageSchema });
export type ImageResponse = z.infer<typeof imageResponseSchema>;

const noParams = z.strictObject({});
const plain = <Code extends string>(code: Code) =>
  z.strictObject({ code: z.literal(code), params: noParams });

/** Why the server refused a request. Codes are stable, and the interface translates them. */
export const apiErrorSchema = z.discriminatedUnion("code", [
  /** What is wrong in the body, as for a file. */
  z.strictObject({
    code: z.literal("invalid_message"),
    params: z.strictObject({ errors: z.array(z.custom<SceneError>()), truncated: z.boolean() }),
  }),
  z.strictObject({
    code: z.literal("not_found"),
    params: z.strictObject({ of: z.enum(["user", "campaign", "file"]), id: z.string() }),
  }),
  plain("forbidden"),
  plain("internal_error"),
  /** The disk of the server is full. Nothing was saved. */
  plain("disk_full"),
  /** There is no session, or it has ended. */
  plain("not_signed_in"),
  /** The link of the players' screen was revoked, or never existed. */
  plain("link_not_valid"),
  /** The request comes from a page of another site, or the server does not know its own address. */
  plain("wrong_origin"),
  plain("request_too_large"),
  z.strictObject({
    code: z.literal("file_too_large"),
    params: z.strictObject({ maxMegabytes: z.int() }),
  }),
  /** Not a PNG, a JPEG or a WebP, whatever its name says. */
  plain("unsupported_image"),
  plain("animated_image"),
  /** Too many pixels, whatever its bytes are. */
  z.strictObject({
    code: z.literal("image_too_large"),
    params: z.strictObject({
      width: z.int(),
      height: z.int(),
      maxSide: z.int(),
      maxMegapixels: z.int(),
    }),
  }),
  /** Cut, or not decodable for any other reason. */
  plain("damaged_image"),
  /** The same for a wrong name, a wrong password and a disabled account. */
  plain("wrong_credentials"),
  /** The current password, while changing one's own. */
  plain("wrong_password"),
  plain("wrong_setup_code"),
  /** The configuration has no setup code. */
  plain("setup_not_configured"),
  /** An administrator already exists. */
  plain("setup_done"),
  plain("name_taken"),
  /** Nobody could manage the accounts any more. */
  plain("last_administrator"),
  z.strictObject({
    code: z.literal("too_many_attempts"),
    params: z.strictObject({ seconds: z.int() }),
  }),
]);
export type ApiError = z.infer<typeof apiErrorSchema>;
export type ApiErrorCode = ApiError["code"];

/** The body of every answer that is not a success, except for paths and methods that do not exist. */
export const errorResponseSchema = z.strictObject({ error: apiErrorSchema });
export type ErrorResponse = z.infer<typeof errorResponseSchema>;
