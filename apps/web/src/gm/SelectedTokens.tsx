import { useTranslation } from "react-i18next";
import { squareAt } from "../rendering/squares.ts";
import { useGm } from "./gm-context.ts";

/** Says which token is selected and where it is, also to screen readers. */
export function SelectedToken() {
  const { t } = useTranslation();
  const { scene, tokens, selectedId } = useGm();
  const token = tokens.find(({ id }) => id === selectedId);
  // The square of a large token is its top left one.
  const toFirst = token && scene ? ((token.size - 1) / 2) * scene.grid.size : 0;
  const square =
    token &&
    scene &&
    squareAt([token.position[0] - toFirst, token.position[1] - toFirst], scene.image, scene.grid);
  return (
    <p className="gm-selected" role="status">
      {token &&
        square &&
        t("gm.tokens.position", {
          name: token.creature.name,
          column: square.column + 1,
          row: square.row + 1,
        })}
    </p>
  );
}
