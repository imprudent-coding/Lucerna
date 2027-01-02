import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";

const round = (value: number) => Math.round(value * 1000) / 1000;

/** A number with small steps, from the buttons and from the up and down keys: ten steps with Shift. */
export function StepField({
  label,
  value,
  step,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  onChange: (value: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  /** While it is typed, as "7" on the way to "70" is not a size. */
  const [typed, setTyped] = useState<string | null>(null);
  const shown = String(round(value));
  const change = (by: number) => {
    const start = Number(typed || value);
    setTyped(null);
    if (Number.isFinite(start)) onChange(round(start + by));
  };
  const commit = () => {
    setTyped(null);
    const number = Number(typed);
    if (typed !== null && typed !== "" && Number.isFinite(number)) onChange(number);
  };
  const press = (event: KeyboardEvent) => {
    const length = event.shiftKey ? step * 10 : step;
    if (event.key === "Enter") commit();
    else if (event.key === "ArrowUp") change(length);
    else if (event.key === "ArrowDown") change(-length);
    else return;
    event.preventDefault();
  };
  const by = new Intl.NumberFormat(i18n.language).format(step);
  return (
    <div className="step-field">
      <label htmlFor={id}>{label}</label>
      <Button aria-label={t("gm.scale.less", { label, by })} onClick={() => change(-step)}>
        <span aria-hidden="true">−</span>
      </Button>
      <input
        id={id}
        type="number"
        step="any"
        value={typed ?? shown}
        onChange={({ target }) => setTyped(target.value)}
        onBlur={commit}
        onKeyDown={press}
      />
      <Button aria-label={t("gm.scale.more", { label, by })} onClick={() => change(step)}>
        <span aria-hidden="true">+</span>
      </Button>
    </div>
  );
}
