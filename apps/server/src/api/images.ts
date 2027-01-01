import { randomUUID } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import {
  IMAGE_LIMITS,
  MAX_FILE_NAME_LENGTH,
  parseEntity,
  uploadImageQuerySchema,
  type Image,
  type ImageResponse,
} from "@lucerna/schema";
import { convertImage } from "../images/convert.ts";
import { imageAnswer } from "../images/deliver.ts";
import { receiveFile, removeImageFiles, writeImageFile } from "../images/files.ts";
import { createImage, findImage, readRevision } from "../storage/index.ts";
import { GM } from "./campaigns.ts";
import { notFound, orNotFound, Problem, type ApiOptions, type Route } from "./route.ts";

/** Uploads being received or waiting for their conversion. They limit the space that they take. */
const MAX_UPLOADS = 20;
const MAX_UPLOADS_PER_USER = 8;
const BUSY_SECONDS = 10;

export function imageRoutes({ database, imageFolder }: ApiOptions): Route[] {
  /** The id of the user of each upload. */
  const uploads: string[] = [];
  const enter = (userId: string) => {
    const own = uploads.filter((id) => id === userId).length;
    if (uploads.length >= MAX_UPLOADS || own >= MAX_UPLOADS_PER_USER) {
      throw new Problem({ code: "too_many_attempts", params: { seconds: BUSY_SECONDS } });
    }
    uploads.push(userId);
    return () => void uploads.splice(uploads.indexOf(userId), 1);
  };

  return [
    {
      method: "POST",
      path: "/api/campaigns/:id/images",
      access: GM,
      readsBody: true,
      async run({ request, id: campaignId, caller }) {
        const { kind, name } = readQuery(request.url);
        const { user } = caller();
        const ref = { ownerId: user.id, campaignId };
        const missing = notFound("campaign", campaignId);
        orNotFound(missing, () => readRevision(database, ref));

        const leave = enter(user.id);
        const id = randomUUID();
        const upload = path.join(imageFolder, `${id}.upload`);
        try {
          const { megabytes } = IMAGE_LIMITS[kind];
          if (!(await receiveFile(request, upload, megabytes * 1_000_000))) {
            throw new Problem({ code: "file_too_large", params: { maxMegabytes: megabytes } });
          }
          const conversion = await convertImage(upload, kind);
          if (!conversion.ok) throw new Problem(conversion.error);
          const { data, format, width, height } = conversion;

          await writeImageFile(imageFolder, id, data);
          const bytes = data.length;
          const label = cleanFileName(name);
          const image: Image = { id, campaignId, kind, format, name: label, width, height, bytes };
          try {
            caller();
            orNotFound(missing, () => createImage(database, ref, image));
          } catch (error) {
            await removeImageFiles(imageFolder, [id]);
            throw error;
          }
          const body: ImageResponse = { image };
          return { status: 201, body };
        } finally {
          await rm(upload, { force: true });
          leave();
        }
      },
    },
    {
      method: "GET",
      path: "/api/campaigns/:id/images/:itemId",
      access: GM,
      run({ request, id: campaignId, itemId, caller }) {
        const missing = notFound("file", itemId);
        const ref = { ownerId: caller().user.id, campaignId };
        const image = orNotFound(missing, () => findImage(database, ref, itemId));
        const answer = image && imageAnswer(imageFolder, image, request);
        if (!answer) throw missing;
        return answer;
      },
    },
  ];
}

function readQuery(url = "") {
  const query = new URLSearchParams(/\?(.*)$/s.exec(url)?.[1]);
  const result = parseEntity(uploadImageQuerySchema, Object.fromEntries(query));
  if (result.ok) return result.entity;
  const { errors, truncated } = result;
  throw new Problem({ code: "invalid_message", params: { errors, truncated } });
}

/** One line that can be shown, without folders and characters that are invisible or reorder the text. */
export function cleanFileName(name: string): string {
  const last = name.split(/[\\/]/).at(-1) ?? "";
  const visible = last.replace(/\p{Z}+/gu, " ").replace(/\p{C}/gu, "");
  // Again, because the cut can leave half of a character.
  return visible
    .trim()
    .slice(0, MAX_FILE_NAME_LENGTH)
    .replace(/\p{Cs}/gu, "")
    .trim();
}
