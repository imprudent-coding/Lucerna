import { randomUUID } from "node:crypto";
import {
  changeCampaignRequestSchema,
  createCampaignRequestSchema,
  type Campaign,
  type CampaignResponse,
  type CampaignsResponse,
  type CampaignSummary,
  type Role,
} from "@lucerna/schema";
import { removeImageFiles } from "../images/files.ts";
import { changeCampaign, createCampaign, deleteCampaign, listCampaigns } from "../storage/index.ts";
import { notFound, orNotFound, type ApiOptions, type Route } from "./route.ts";

/** An administrator does what a GM does, and reaches only their own campaigns too. */
export const GM: readonly Role[] = ["administrator", "gm"];

export function campaignRoutes({ database, imageFolder, tables }: ApiOptions): Route[] {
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
            knownCreatureIds: [],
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
        const changes = body(changeCampaignRequestSchema);
        const ref = { ownerId: caller().user.id, campaignId: id };
        const campaign = orNotFound(notFound("campaign", id), () =>
          changeCampaign(database, ref, changes),
        );
        tables.reload([id]);
        return { status: 200, body: campaignAnswer(campaign) };
      },
    },
    {
      method: "DELETE",
      path: "/api/campaigns/:id",
      access: GM,
      async run({ id, caller }) {
        const ref = { ownerId: caller().user.id, campaignId: id };
        const { imageIds, otherCampaigns } = orNotFound(notFound("campaign", id), () =>
          deleteCampaign(database, ref),
        );
        tables.close(id);
        tables.reload(otherCampaigns.map(({ campaignId }) => campaignId));
        await removeImageFiles(imageFolder, imageIds);
        return { status: 204 };
      },
    },
  ];
}
