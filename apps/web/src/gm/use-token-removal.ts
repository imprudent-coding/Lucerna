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

/** Takes a token off its scene at once, with a way back instead of a question. */
export function useTokenRemoval(
  state: TableState,
  send: Gm["send"],
): (token: SceneToken) => Promise<void> {
  const { t } = useTranslation();
  const notify = useNotify();
  const latest = useRef(state);
  /** Those that can be put back, by the topic of their message. */
  const offers = useRef(new Map<string, Token>());
  useEffect(() => {
    latest.current = state;
    for (const [topic, token] of offers.current) {
      if (canReturn(state, token)) continue;
      offers.current.delete(topic);
      notify.withdraw(topic);
    }
  }, [state, notify]);
  return useCallback(
    async ({ id, creature }) => {
      const token = latest.current.tokens.find((other) => other.id === id);
      if (!token) return;
      const answer = await send({ type: "remove_token", tokenId: id });
      if (!answer.ok) return;
      const { sceneId, creatureId, hidden } = token;
      const topic = `removed-${id}`;
      offers.current.set(topic, token);
      notify.info(t("gm.tokens.removed", { name: creature.name }), topic, {
        label: t("gm.tokens.putBack"),
        run: () => {
          const { creatures, scenes } = latest.current;
          const now = creatures.find((other) => other.id === creatureId) ?? creature;
          const scene = scenes.find((other) => other.id === sceneId);
          // As if it had stayed: the size of its creature can have changed, unless it had its own.
          const { position, size } = resizeToken(
            token,
            token.size === creature.size ? now.size : token.size,
            now,
            scene,
          );
          void send({
            type: "place_tokens",
            sceneId,
            tokens: [{ creatureId, position, size, hidden }],
          });
        },
      });
    },
    [send, notify, t],
  );
}
