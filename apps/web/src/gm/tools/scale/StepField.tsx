import type { Language } from "@lucerna/schema";
import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../../components/buttons.tsx";
import { parseNumber, writeNumber } from "../../../i18n/format.ts";

const round = (value: number) => Math.round(value * 1000) / 1000;

/** A number with small steps, from the buttons and from the up and down keys: ten steps with Shift. */
export function StepField({
  label,
  value,
  step,
  isValid = () => true,
  error,
  onWrong,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  isValid?: (value: number) => boolean;
  /** What was typed stays in the field as long as there is one. */
  error: string | undefined;
  /** What was typed cannot be used. */
  onWrong: () => void;
  onChange: (value: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const language = i18n.language as Language;
  const id = useId();
  const [typed, setTyped] = useState("");
  /** Until the end, as "7" on the way to "70" is not a size. */
  const [isTyping, setIsTyping] = useState(false);
  const isOwn = isTyping || error !== undefined;
  const accept = (next: number | null) => {
    setIsTyping(false);
    if (next !== null && isValid(next)) onChange(next);
    else {
      // The buttons can also go too far.
      if (next !== null) setTyped(writeNumber(next, language));
      onWrong();
    }
  };
  const change = (by: number) =>
    accept(round(((isOwn ? parseNumber(typed, language) : null) ?? value) + by));
  const press = (event: KeyboardEvent) => {
    const length = event.shiftKey ? step * 10 : step;
    // First it shows the correction on the map. Without one to show, the key is for the step.
    if (event.key === "Enter" && isTyping) accept(parseNumber(typed, language));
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
        inputMode="decimal"
        autoComplete="off"
        aria-invalid={error !== undefined}
        aria-describedby={error && `${id}-error`}
        value={isOwn ? typed : writeNumber(round(value), language)}
        onChange={({ target }) => {
          setTyped(target.value);
          setIsTyping(true);
        }}
        onBlur={() => {
          if (isTyping) accept(parseNumber(typed, language));
        }}
        onKeyDown={press}
      />
      <Button aria-label={t("gm.scale.more", { label, by })} onClick={() => change(step)}>
        <span aria-hidden="true">+</span>
      </Button>
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
