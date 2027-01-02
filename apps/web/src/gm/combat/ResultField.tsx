import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { MAX_INITIATIVE } from "@lucerna/schema";
import { useCombat } from "./combat-context.ts";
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
  const { setResults, undo } = useCombat();
  const noteId = useId();
  /** What was typed, until the server has it. If it refuses, it stays. */
  const [typed, setTyped] = useState<string | null>(null);
  const [isWrong, setIsWrong] = useState(false);
  const [isRefused, setIsRefused] = useState(false);
  const sent = useRef<{ readonly value: number | null } | null>(null);

  const forget = () => {
    setTyped(null);
    setIsWrong(false);
    setIsRefused(false);
  };
  const save = (): boolean => {
    if (typed === null) return true;
    const value = parseResult(typed);
    if (value === undefined) {
      setIsWrong(true);
      return false;
    }
    if (sent.current?.value === value) return true;
    if (value === result) {
      forget();
      return true;
    }
    const sending = { value };
    sent.current = sending;
    void setResults([{ creatureId, result: value }]).then((ok) => {
      if (sent.current === sending) sent.current = null;
      setIsRefused(!ok);
      // Something else can have been typed meanwhile.
      if (ok) setTyped((now) => (now === typed ? null : now));
    });
    return true;
  };

  const note = isWrong
    ? t("gm.combat.wrongResult", { min: -MAX_INITIATIVE, max: MAX_INITIATIVE })
    : isRefused && typed !== null
      ? t("gm.combat.notSaved")
      : null;
  return (
    <>
      <input
        className="combat-result"
        aria-label={t("gm.combat.resultOf", { name })}
        aria-invalid={isWrong}
        aria-describedby={note ? noteId : undefined}
        data-typed={typed !== null}
        data-refused={isRefused}
        autoComplete="off"
        placeholder="–"
        value={typed ?? (result === null ? "" : String(result))}
        onFocus={({ target }) => target.select()}
        onChange={({ target }) => {
          // The undo of the browser, from its menu, can change a field that was left.
          if (target !== document.activeElement) return;
          setTyped(target.value);
          setIsWrong(false);
          setIsRefused(false);
        }}
        onBlur={save}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            // Or it would press the button that takes the focus.
            event.preventDefault();
            if (!event.repeat && save()) onNext();
          } else if (event.key === "Escape") {
            forget();
          } else if ((event.ctrlKey || event.metaKey) && /^[zy]$/i.test(event.key)) {
            // That of the browser goes back through the fields already left, one after the other.
            event.preventDefault();
            if (event.key.toLowerCase() === "y" || event.shiftKey || event.repeat) return;
            if (typed !== null && !sent.current) forget();
            else undo();
          }
        }}
      />
      {note !== null && (
        <span id={noteId} className="combat-note" role="alert">
          {note}
        </span>
      )}
    </>
  );
}
