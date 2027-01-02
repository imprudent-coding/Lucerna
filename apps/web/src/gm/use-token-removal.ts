import type { Token } from "@lucerna/schema";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNotify } from "../components/notifications.tsx";
import type { SceneToken } from "../map/map-model.ts";
import type { Gm } from "./gm-context.ts";

/** Takes a token off its scene at once, with a way back instead of a question. */
export function useTokenRemoval(
  tokens: readonly Token[],
  send: Gm["send"],
): (token: SceneToken) => Promise<void> {
  const { t } = useTranslation();
  const notify = useNotify();
  const latest = useRef(tokens);
  useEffect(() => {
    latest.current = tokens;
  });
  return useCallback(
    async ({ id, creature }) => {
      const token = latest.current.find((other) => other.id === id);
      if (!token) return;
      const answer = await send({ type: "remove_token", tokenId: id });
      if (!answer.ok) return;
      const { sceneId, creatureId, position, size, hidden } = token;
      notify.info(t("gm.tokens.removed", { name: creature.name }), undefined, {
        label: t("gm.tokens.putBack"),
        run: () =>
          void send({
            type: "place_tokens",
            sceneId,
            tokens: [{ creatureId, position, size, hidden }],
          }),
      });
    },
    [send, notify, t],
  );
}
