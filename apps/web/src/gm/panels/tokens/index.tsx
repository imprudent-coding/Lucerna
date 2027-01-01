import { useTranslation } from "react-i18next";
import { EmptyState } from "../../../components/states.tsx";
import type { GmPanel } from "../../extensions.ts";
import { useGm } from "../../gm-context.ts";

/** The tokens of the scene. Selecting one here is the keyboard alternative to a click on the map. */
function TokensPanel() {
  const { t } = useTranslation();
  const { tokens, selectedId, select, openTokenMenu } = useGm();
  if (tokens.length === 0) return <EmptyState title={t("gm.tokens.empty")} />;
  return (
    <>
      <p className="gm-panel-help">{t("gm.tokens.help")}</p>
      <ul className="gm-list">
        {tokens.map(({ id, creature, isHidden }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={id === selectedId}
              onContextMenu={(event) => {
                event.preventDefault();
                openTokenMenu(id, [event.clientX, event.clientY]);
              }}
              onClick={() => select(id === selectedId ? null : id)}
            >
              <span>{creature.name}</span>
              {isHidden && <span className="gm-list-note">{t("gm.tokens.hidden")}</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

export default {
  id: "tokens",
  order: 10,
  name: (t) => t("gm.tokens.title"),
  Content: TokensPanel,
} satisfies GmPanel;
