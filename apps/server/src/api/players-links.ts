import { createHmac, timingSafeEqual } from "node:crypto";
import {
  openPlayersScreenRequestSchema,
  type PlayersLinkResponse,
  type PlayersScreenResponse,
} from "@lucerna/schema";
import { findPlayersImage, imageAnswer } from "../images/deliver.ts";
import {
  createPlayersLink,
  deletePlayersLink,
  findPlayersLinkById,
  readPlayersLink,
  type OpenPlayersLink,
} from "../storage/index.ts";
import { GM } from "./campaigns.ts";
import { playersCookie, readPlayersCookie } from "./cookies.ts";
import { notFound, orNotFound, Problem, problem, type ApiOptions, type Route } from "./route.ts";

/** The link of the players' screen for its owner, and what the screen itself asks. */
export function playersLinkRoutes(options: ApiOptions): Route[] {
  const { database, imageFolder, tables, checkPlayersKey } = options;
  const ofOwner = <Result>(
    ownerId: string,
    campaignId: string,
    work: (ref: { ownerId: string; campaignId: string }) => Result,
  ) => orNotFound(notFound("campaign", campaignId), () => work({ ownerId, campaignId }));

  return [
    {
      method: "GET",
      path: "/api/campaigns/:id/players-link",
      access: GM,
      run({ id, caller }) {
        const link = ofOwner(caller().user.id, id, (ref) => readPlayersLink(database, ref));
        const body: PlayersLinkResponse = { key: link?.key ?? null };
        return { status: 200, body };
      },
    },
    {
      // A new link, in place of the old one.
      method: "POST",
      path: "/api/campaigns/:id/players-link",
      access: GM,
      run({ id, caller }) {
        const { key } = ofOwner(caller().user.id, id, (ref) => createPlayersLink(database, ref));
        tables.closePlayers(id);
        const body: PlayersLinkResponse = { key };
        return { status: 201, body };
      },
    },
    {
      method: "DELETE",
      path: "/api/campaigns/:id/players-link",
      access: GM,
      run({ id, caller }) {
        ofOwner(caller().user.id, id, (ref) => deletePlayersLink(database, ref));
        tables.closePlayers(id);
        return { status: 204 };
      },
    },
    {
      method: "POST",
      path: "/api/players-screens",
      access: "anyone",
      run({ body, client }) {
        const { key } = body(openPlayersScreenRequestSchema);
        const { link, seconds } = checkPlayersKey(key, client.address);
        if (!link) {
          throw seconds > 0
            ? new Problem({ code: "too_many_attempts", params: { seconds } })
            : problem("link_not_valid");
        }
        const path = `/api/players-screens/${link.id}`;
        const cookies = [playersCookie(cookieValue(link), path, client.secure)];
        const answer: PlayersScreenResponse = { id: link.id };
        return { status: 200, body: answer, cookies };
      },
    },
    {
      // Any refusal is the one of an image that does not exist.
      method: "GET",
      path: "/api/players-screens/:id/images/:itemId",
      access: "anyone",
      run({ request, client, id, itemId }) {
        const link = findPlayersLinkById(database, id);
        const view =
          link && isSame(readPlayersCookie(request, client.secure), cookieValue(link))
            ? tables.viewOfPlayers(link.ref.campaignId)
            : undefined;
        const image = link && view && findPlayersImage(database, link.ref, view, itemId);
        const answer = image && imageAnswer(imageFolder, image, request);
        if (!answer) throw notFound("file", itemId);
        return answer;
      },
    },
  ];
}

/** Made from the key, so that it changes with it and nothing else has to be stored. It does not reveal it. */
const cookieValue = ({ id, key }: OpenPlayersLink) =>
  createHmac("sha256", key).update(id).digest("base64url");

function isSame(given: string | undefined, expected: string): boolean {
  const [one, other] = [Buffer.from(given ?? ""), Buffer.from(expected)];
  return one.length === other.length && timingSafeEqual(one, other);
}
