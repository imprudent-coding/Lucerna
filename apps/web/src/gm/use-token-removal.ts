import type { TableState, Token } from "@lucerna/schema";
import { resizeToken } from "@lucerna/table";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNotify } from "../components/notifications.tsx";
import type { SceneToken } from "../map/map-model.ts";
import type { Gm } from "./gm-context.ts";

/** Not after its creature was placed there again, or if the creature or the scene is gone. */
const canReturn = ({ tokens, creatures, scenes }: TableState, { sceneId, creatureId }: Token) =>
  scenes.some(({ id }) => id === sceneId) &&
  creatures.some(({ id }) => id === creatureId) &&
  !tokens.some((token) => token.sceneId === sceneId && token.creatureId === creatureId);

/** Takes tokens off their scene at once, with a way back instead of a question. */
export function useTokenRemoval(
  state: TableState,
  send: Gm["send"],
): (tokens: readonly SceneToken[]) => Promise<void> {
  const { t } = useTranslation();
  const notify = useNotify();
  const latest = useRef(state);
  /** Those that can be put back, by the topic of their message. */
  const offers = useRef(new Map<string, readonly Token[]>());
  useEffect(() => {
    latest.current = state;
    for (const [topic, removed] of offers.current) {
      if (removed.some((token) => canReturn(state, token))) continue;
      offers.current.delete(topic);
      notify.withdraw(topic);
    }
  }, [state, notify]);
  return useCallback(
    async (chosen) => {
      const before = latest.current.tokens.filter(({ id }) =>
        chosen.some((other) => other.id === id),
      );
      const answers = await Promise.all(
        before.map(({ id }) => send({ type: "remove_token", tokenId: id })),
      );
      const removed = before.filter((_, index) => answers[index]?.ok);
      const [first] = removed;
      if (!first) return;
      const creatureOf = new Map(chosen.map(({ id, creature }) => [id, creature]));
      const text =
        removed.length > 1
          ? t("gm.tokens.removedCount", { count: removed.length })
          : t("gm.tokens.removed", { name: creatureOf.get(first.id)?.name });
      const topic = `removed-${first.id}`;
      offers.current.set(topic, removed);
      notify.info(text, topic, {
        label: t("gm.tokens.putBack"),
        run: () => {
          const { current: state } = latest;
          const scene = state.scenes.find(({ id }) => id === first.sceneId);
          const tokens = removed.flatMap((token) => {
            const { creatureId, hidden } = token;
            const then = creatureOf.get(token.id);
            const now = state.creatures.find(({ id }) => id === creatureId);
            if (!now || !canReturn(state, token)) return [];
            // As if it had stayed: the size of its creature can have changed, unless it had its own.
            const { position, size } = resizeToken(
              token,
              token.size === then?.size ? now.size : token.size,
              now,
              scene,
            );
            return { creatureId, position, size, hidden };
          });
          if (tokens.length > 0)
            void send({ type: "place_tokens", sceneId: first.sceneId, tokens });
        },
      });
    },
    [send, notify, t],
  );
}
