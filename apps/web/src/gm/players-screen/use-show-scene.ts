import { hasProvisionalGrid } from "@lucerna/table";
import type { Scene, TableState } from "@lucerna/schema";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNotify } from "../../components/notifications.tsx";
import { navigate } from "../../routes.ts";
import type { Gm } from "../gm-context.ts";

/**
 * Chooses the scene of the players. A GM who was on it follows the players to the new one. One who
 * was preparing another scene stays there.
 */
export function useShowScene({
  state,
  scene,
  send,
  openScene,
}: Pick<Gm, "scene" | "send" | "openScene"> & { state: TableState }) {
  /** Its grid is not set: the GM is asked first. */
  const [asked, setAsked] = useState<Scene | null>(null);
  const { t } = useTranslation();
  const notify = useNotify();
  const isGone = asked !== null && !state.scenes.some(({ id }) => id === asked.id);
  useEffect(() => {
    if (isGone) notify.info(t("gm.scenes.deleted", { name: asked.name }));
  }, [isGone, asked, notify, t]);

  const show = async (sceneId: string, options?: { isSilent?: boolean }) => {
    const isFollowing = state.scene !== undefined && state.scene.id === scene?.id;
    // An address without a scene shows that of the players.
    if (!isFollowing && scene) {
      navigate({ page: "table", campaignId: state.campaign.id, sceneId: scene.id });
    }
    const answer = await send({ type: "show_scene", sceneId }, options);
    if (answer.ok && isFollowing) openScene(sceneId);
    return answer;
  };
  const latest = useRef({ show, state });
  useEffect(() => {
    latest.current = { show, state };
  });
  const showScene = useCallback((sceneId: string) => {
    const { scenes, scene: shown } = latest.current.state;
    const chosen = scenes.find(({ id }) => id === sceneId);
    if (!chosen || chosen.id === shown?.id) return;
    if (hasProvisionalGrid(chosen)) setAsked(chosen);
    else void latest.current.show(sceneId);
  }, []);
  return {
    showScene,
    asked: isGone ? null : asked,
    confirmShow: () =>
      asked
        ? show(asked.id, { isSilent: true })
        : Promise.resolve({ ok: true as const, value: undefined }),
    stopAsking: useCallback(() => setAsked(null), []),
  };
}
