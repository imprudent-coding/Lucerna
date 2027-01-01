import { randomUUID } from "node:crypto";
import {
  createCampaignRequestSchema,
  renameCampaignRequestSchema,
  type Campaign,
  type CampaignResponse,
  type CampaignsResponse,
  type CampaignSummary,
  type Role,
} from "@lucerna/schema";
import {
  createCampaign,
  deleteCampaign,
  listCampaigns,
  renameCampaign,
  StorageError,
} from "../storage/index.ts";
import { notFound, type ApiOptions, type Route } from "./route.ts";

/** An administrator does what a GM does, and reaches only their own campaigns too. */
const GM: readonly Role[] = ["administrator", "gm"];

export function campaignRoutes({ database }: ApiOptions): Route[] {
  const summary = ({ id, name, distanceUnit }: Campaign): CampaignSummary => ({
    id,
    name,
    distanceUnit,
  });
  const campaignAnswer = (campaign: Campaign): CampaignResponse => ({
    campaign: summary(campaign),
  });

  return [
    {
      method: "GET",
      path: "/api/campaigns",
      access: GM,
      run({ caller }) {
        const { entities, unreadable } = listCampaigns(database, caller().user.id);
        const body: CampaignsResponse = { campaigns: entities.map(summary), unreadable };
        return { status: 200, body };
      },
    },
    {
      method: "POST",
      path: "/api/campaigns",
      access: GM,
      run({ body, caller }) {
        const { name, distanceUnit } = body(createCampaignRequestSchema);
        const { user } = caller();
        const language = user.language ?? "en";
        const id = randomUUID();
        const { campaign } = createCampaign(
          database,
          {
            id,
            ownerId: user.id,
            name,
            gmNotes: "",
            distanceUnit: distanceUnit ?? (language === "it" ? "metres" : "feet"),
            tips: [],
            showWounded: false,
          },
          {
            id: randomUUID(),
            campaignId: id,
            visionMode: "active_highlighted",
            initiative: [],
            curtain: { lowered: false },
            playersScreenLanguage: language,
          },
        );
        return { status: 201, body: campaignAnswer(campaign) };
      },
    },
    {
      method: "PATCH",
      path: "/api/campaigns/:id",
      access: GM,
      run({ id, body, caller }) {
        const { name } = body(renameCampaignRequestSchema);
        const ref = { ownerId: caller().user.id, campaignId: id };
        const campaign = orNotFound(id, () => renameCampaign(database, ref, name));
        return { status: 200, body: campaignAnswer(campaign) };
      },
    },
    {
      method: "DELETE",
      path: "/api/campaigns/:id",
      access: GM,
      run({ id, caller }) {
        const ref = { ownerId: caller().user.id, campaignId: id };
        orNotFound(id, () => deleteCampaign(database, ref));
        return { status: 204 };
      },
    },
  ];
}

function orNotFound<Result>(id: string, work: () => Result): Result {
  try {
    return work();
  } catch (error) {
    if (error instanceof StorageError && error.code === "not_found") throw notFound("campaign", id);
    throw error;
  }
}
