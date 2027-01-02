import type { Token } from "@lucerna/schema";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNotify } from "../components/notifications.tsx";
import type { SceneToken } from "../map/map-model.ts";
import type { Gm } from "./gm-context.ts";

/** Takes tokens off their scene at once, with a way back instead of a question. */
export function useTokenRemoval(
  tokens: readonly Token[],
  send: Gm["send"],
): (tokens: readonly SceneToken[]) => Promise<void> {
  const { t } = useTranslation();
  const notify = useNotify();
  const latest = useRef(tokens);
  useEffect(() => {
    latest.current = tokens;
  });
  return useCallback(
    async (chosen) => {
      const before = latest.current.filter(({ id }) => chosen.some((other) => other.id === id));
      const answers = await Promise.all(
        before.map(({ id }) => send({ type: "remove_token", tokenId: id })),
      );
      const removed = before.filter((_, index) => answers[index]?.ok);
      const [first] = removed;
      if (!first) return;
      const name = chosen.find(({ id }) => id === first.id)?.creature.name;
      const text =
        removed.length > 1
          ? t("gm.tokens.removedCount", { count: removed.length })
          : t("gm.tokens.removed", { name });
      notify.info(text, undefined, {
        label: t("gm.tokens.putBack"),
        run: () =>
          void send({
            type: "place_tokens",
            sceneId: first.sceneId,
            tokens: removed.map(({ creatureId, position, size, hidden }) => ({
              creatureId,
              position,
              size,
              hidden,
            })),
          }),
      });
    },
    [send, notify, t],
  );
}
