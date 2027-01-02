import type { Language } from "@lucerna/schema";
import { useTranslation } from "react-i18next";
import { Select } from "../../components/fields.tsx";
import { formatNumber } from "../../i18n/format.ts";
import { SIZES } from "./model.ts";

const NAMES = Object.keys(SIZES) as (keyof typeof SIZES)[];
const SAME = "same";

/** The sizes of the rules, and the present one if it is another. Null is that of the creature. */
export function SizeSelect<Value extends number | null>({
  label,
  value,
  hasSame,
  onChange,
}: {
  label: string;
  value: Value;
  /** Null can be chosen. */
  hasSame: null extends Value ? true : false;
  onChange: (value: Value) => void;
}) {
  const { t, i18n } = useTranslation();
  const isKnown = value === null || NAMES.some((name) => SIZES[name] === value);
  const options = [
    ...(hasSame ? [{ value: SAME, label: t("gm.creatures.sizes.same") }] : []),
    ...NAMES.map((name) => ({
      value: String(SIZES[name]),
      label: t(`gm.creatures.sizes.${name}`),
    })),
    ...(isKnown
      ? []
      : [
          {
            value: String(value),
            label: t("gm.creatures.sizes.other", {
              size: formatNumber(value, i18n.language as Language),
            }),
          },
        ]),
  ];
  return (
    <Select
      label={label}
      value={value === null ? SAME : String(value)}
      options={options}
      onChange={(chosen) => onChange((chosen === SAME ? null : Number(chosen)) as Value)}
    />
  );
}
