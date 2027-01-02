import { useTranslation } from "react-i18next";
import { Button } from "../../components/buttons.tsx";
import { OPENING_TYPES, type OpeningType } from "./openings.ts";

/** `value` is undefined if those selected are not all of one type. */
export function OpeningTypeButtons({
  value,
  onChoose,
}: {
  value: OpeningType | undefined;
  onChoose: (type: OpeningType) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="editor-types" role="group" aria-label={t("gm.openings.types")}>
      {OPENING_TYPES.map((type) => (
        <Button
          key={type}
          aria-pressed={type === value}
          aria-keyshortcuts="T"
          onClick={() => onChoose(type)}
        >
          {t(`gm.openings.type.${type}`)}
        </Button>
      ))}
    </div>
  );
}
