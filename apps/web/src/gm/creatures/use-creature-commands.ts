import { useTranslation } from "react-i18next";
import type { CommandInput, Result, UploadedImage } from "../../backend/backend.ts";
import { useBackend } from "../../backend/context.tsx";
import { useGm } from "../gm-context.ts";
import { drawInitialsPicture, isInitials } from "./initials.ts";
import { findOwner } from "./model.ts";

/** What needs more than one command. */
export function useCreatureCommands() {
  const { i18n } = useTranslation();
  const { requests } = useBackend();
  const { state, send, getState } = useGm();
  const campaignId = state.campaign.id;

  /** One after the other, until one is refused. */
  const sendAll = async (
    commands: readonly CommandInput[],
    options?: Parameters<typeof send>[1],
  ): Promise<Result<unknown>> => {
    for (const command of commands) {
      const answer = await send(command, options);
      if (!answer.ok) return answer;
    }
    return { ok: true, value: undefined };
  };

  const uploadInitials = async (name: string): Promise<Result<UploadedImage>> =>
    requests.uploadImage(campaignId, "token", await drawInitialsPicture(name));

  /** After its name was given or changed. */
  const redrawInitials = async (
    id: string,
    options?: Parameters<typeof send>[1],
  ): Promise<Result<unknown>> => {
    const owner = findOwner(getState(), id);
    const old = owner?.entity.appearances.filter((appearance) => isInitials(appearance, i18n));
    if (!owner || !old?.length) return { ok: true, value: undefined };
    const image = await uploadInitials(owner.entity.name);
    if (!image.ok) return image;
    return sendAll(
      old.map((appearance) => ({
        type: "edit_appearance",
        owner: { kind: owner.kind, id },
        appearanceId: appearance.id,
        changes: { imageId: image.value.id },
      })),
      options,
    );
  };

  return { sendAll, uploadInitials, redrawInitials };
}
