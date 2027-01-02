import { useTranslation } from "react-i18next";
import { useGm } from "../gm-context.ts";
import { EyeIcon } from "./icons.tsx";

/** Over the map: whether the players see it too. The border of the map says the same. */
export function SceneBadge() {
  const { t } = useTranslation();
  const { state, scene, vision } = useGm();
  const isShown = scene !== undefined && scene.id === state.scene?.id;
  const text = () => {
    if (isShown && vision.isFrozen) return t("gm.vision.frozenScene");
    if (!isShown) return t("gm.players.onlyYou");
    return t(state.session.framing ? "gm.players.seeArea" : "gm.players.seeThis");
  };
  return (
    <p className="scene-badge" role="status" data-shown={isShown}>
      <EyeIcon isCrossed={!isShown} />
      {text()}
    </p>
  );
}
