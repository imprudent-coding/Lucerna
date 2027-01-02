import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "../../components/buttons.tsx";
import { CloseIcon } from "../../components/icons.tsx";
import { useCombat } from "./combat-context.ts";
import { describeMarker } from "./describe.ts";
import type { NewsItem } from "./news.ts";

export const describeNews = (t: TFunction, item: NewsItem): string =>
  item.kind === "expired"
    ? t("gm.combat.expired", { name: item.name, marker: describeMarker(t, item.marker) })
    : t("gm.combat.check", { name: item.name, difficulty: item.difficulty });

/** What expired and the concentration checks, until the GM dismisses them, and who has a hidden turn. */
export function CombatNews() {
  const { t } = useTranslation();
  const { news, dismiss, warning } = useCombat();
  if (news.length === 0 && warning === null) return null;
  return (
    <div className="combat-news">
      {warning !== null && <p className="combat-warning">{warning}</p>}
      {news.length > 0 && (
        <ul aria-label={t("gm.combat.news")}>
          {news.map((item) => (
            <li key={item.key} data-kind={item.kind}>
              <span>{describeNews(t, item)}</span>
              <IconButton
                label={t("gm.combat.dismiss", { news: describeNews(t, item) })}
                icon={<CloseIcon />}
                tooltipSide="bottom-left"
                data-tooltip={t("gm.combat.dismissShort")}
                onClick={() => dismiss(item.key)}
              />
            </li>
          ))}
        </ul>
      )}
      {news.length > 1 && <Button onClick={() => dismiss()}>{t("gm.combat.dismissAll")}</Button>}
    </div>
  );
}
