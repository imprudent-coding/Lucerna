import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useGm } from "../gm-context.ts";
import { parseResult } from "./model.ts";

/** The result of a creature. Enter saves it and goes to the next one, as does leaving the field. */
export function ResultField({
  creatureId,
  name,
  result,
  onNext,
}: {
  creatureId: string;
  name: string;
  result: number | null;
  onNext: () => void;
}) {
  const { t } = useTranslation();
  const { send } = useGm();
  /** What was typed, until the server has it. If it refuses, it stays. */
  const [typed, setTyped] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const sent = useRef<{ readonly value: number | null } | null>(null);

  const save = (): boolean => {
    if (typed === null) return true;
    const value = parseResult(typed);
    if (value === undefined) {
      setIsWrong(true);
      return false;
    }
    if (sent.current?.value === value) return true;
    if (value === result) {
      setTyped(null);
      return true;
    }
    const sending = { value };
    sent.current = sending;
    void send({ type: "set_initiative", results: [{ creatureId, result: value }] }).then(
      ({ ok }) => {
        if (sent.current === sending) sent.current = null;
        // Something else can have been typed meanwhile.
        if (ok) setTyped((now) => (now === typed ? null : now));
      },
    );
    return true;
  };

  return (
    <input
      className="combat-result"
      aria-label={t("gm.combat.resultOf", { name })}
      aria-invalid={isWrong}
      aria-description={isWrong ? t("gm.combat.wrongResult") : undefined}
      title={isWrong ? t("gm.combat.wrongResult") : undefined}
      autoComplete="off"
      placeholder="–"
      value={typed ?? (result === null ? "" : String(result))}
      onFocus={({ target }) => target.select()}
      onChange={({ target }) => {
        setTyped(target.value);
        setIsWrong(false);
      }}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          // Or it would press the button that takes the focus.
          event.preventDefault();
          if (!event.repeat && save()) onNext();
        } else if (event.key === "Escape") {
          setTyped(null);
          setIsWrong(false);
        }
      }}
    />
  );
}
