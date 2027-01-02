import { useTranslation } from "react-i18next";
import { squareAt } from "../rendering/squares.ts";
import { useGm } from "./gm-context.ts";

/** Says which token is selected and where it is, or how many are, also to screen readers. */
export function SelectedTokens() {
  const { t } = useTranslation();
  const { scene, selected, vision } = useGm();
  const [token] = selected;
  const hidden = selected.filter(({ isHidden }) => isHidden).length;
  const describe = () => {
    if (!token || !scene) return null;
    if (selected.length > 1) return t("gm.tokens.selected", { count: selected.length });
    // The square of a large token is its top left one.
    const toFirst = ((token.size - 1) / 2) * scene.grid.size;
    const [x, y] = token.position;
    const square = squareAt([x - toFirst, y - toFirst], scene.image, scene.grid);
    return t("gm.tokens.position", {
      name: token.creature.name,
      column: square.column + 1,
      row: square.row + 1,
    });
  };
  return (
    <p className="gm-selected" role="status">
      {describe()}
      {hidden > 0 && (
        <span>
          {selected.length > 1
            ? t("gm.tokens.hiddenCount", { count: hidden })
            : t("gm.tokens.isHidden")}
        </span>
      )}
      {/* A hidden one is never seen. */}
      {token && selected.length === 1 && !token.isHidden && vision.unseenIds.has(token.id) && (
        <span>{t("gm.vision.unseen")}</span>
      )}
    </p>
  );
}
