import type { Creature } from "@lucerna/schema";
import { MAX_DEATH_SAVES, MAX_HIT_POINTS } from "@lucerna/schema";
import { useId, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CombatPart } from "../../../extensions.ts";
import { useGm } from "../../../gm-context.ts";
import { useCombat } from "../../combat-context.ts";
import { describeHealth, parseHitPoints } from "../../health.ts";
import "../../markers/markers.css";

function useUndoKey(): (event: KeyboardEvent, isEmpty: boolean) => void {
  const { undo } = useCombat();
  return (event, isEmpty) => {
    if (!isEmpty || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z") return;
    // That of the browser would bring back what was already applied.
    event.preventDefault();
    if (!event.repeat && !event.shiftKey) undo();
  };
}

/** Applied with Enter only: two times the same damage are two blows. */
function HitPointsField({
  creatures,
  label,
  isAsked = false,
}: {
  creatures: readonly Creature[];
  label: string;
  /** It is the one that the shortcut looks for. */
  isAsked?: boolean;
}) {
  const { t } = useTranslation();
  const { change } = useCombat();
  const noteId = useId();
  const undoKey = useUndoKey();
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [only] = creatures.length === 1 ? creatures : [];

  const apply = async () => {
    const typed = text;
    if (typed.trim() === "") return;
    const parsed = parseHitPoints(typed);
    if (!parsed) return setNote(t("gm.combat.health.wrong"));
    if (parsed.kind === "exact" && !only) return setNote(t("gm.combat.health.onlyOne"));
    if (parsed.kind === "exact" && only && parsed.value > only.hitPoints.max) {
      return setNote(t("gm.combat.health.tooMany", { max: only.hitPoints.max }));
    }
    const creatureIds = creatures.map(({ id }) => id);
    setText("");
    const isDone = await change(
      parsed.kind === "exact"
        ? { type: "set_hit_points", creatureId: creatureIds[0] ?? "", current: parsed.value }
        : {
            type: parsed.kind === "damage" ? "apply_damage" : "apply_healing",
            creatureIds,
            amount: parsed.amount,
          },
      (before, after) => describeHealth(t, before, after),
    );
    // Something else can have been typed meanwhile.
    if (!isDone) setText((now) => (now === "" ? typed : now));
  };

  return (
    <>
      <input
        className="health-field"
        aria-label={label}
        aria-invalid={note !== null}
        aria-describedby={note === null ? undefined : noteId}
        aria-description={note === null ? t("gm.combat.health.fieldHelp") : undefined}
        data-asked={isAsked ? "health" : undefined}
        autoComplete="off"
        placeholder={"\u22128 +5"}
        value={text}
        onChange={({ target }) => {
          setText(target.value);
          setNote(null);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            if (!event.repeat) void apply();
          } else if (event.key === "Escape" && text !== "") {
            event.stopPropagation();
            setText("");
            setNote(null);
          } else undoKey(event, text === "");
        }}
      />
      {note !== null && (
        <span id={noteId} className="health-note" role="alert">
          {note}
        </span>
      )}
    </>
  );
}

/** The new value takes the place of the old one, as in the rules: they never add up. */
function TemporaryField({ creatures }: { creatures: readonly Creature[] }) {
  const { t } = useTranslation();
  const { change } = useCombat();
  const undoKey = useUndoKey();
  const [text, setText] = useState("");
  const [isWrong, setIsWrong] = useState(false);
  const values = new Set(creatures.map(({ hitPoints }) => hitPoints.temporary));
  const [value] = values;
  const apply = async () => {
    const typed = text;
    if (typed.trim() === "") return;
    const amount = /^\+?\d{1,9}$/.test(typed.trim()) ? Number(typed) : Infinity;
    if (amount > MAX_HIT_POINTS) return setIsWrong(true);
    setText("");
    const creatureIds = creatures.map(({ id }) => id);
    const isDone = await change({ type: "set_temporary_hit_points", creatureIds, amount });
    if (!isDone) setText((now) => (now === "" ? typed : now));
  };
  return (
    <input
      aria-invalid={isWrong}
      aria-label={t("gm.combat.health.temporaryLong")}
      aria-description={t("gm.combat.health.temporaryHelp")}
      autoComplete="off"
      inputMode="numeric"
      placeholder={values.size === 1 ? String(value) : "–"}
      value={text}
      onChange={({ target }) => {
        setText(target.value);
        setIsWrong(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          if (!event.repeat) void apply();
        } else if (event.key === "Escape" && text !== "") {
          event.stopPropagation();
          setText("");
          setIsWrong(false);
        } else undoKey(event, text === "");
      }}
    />
  );
}

function HitPoints({ creature: { hitPoints, armorClass } }: { creature: Creature }) {
  const { t } = useTranslation();
  const { current, max, temporary } = hitPoints;
  return (
    <>
      <span
        className="health-points"
        data-low={current * 2 <= max}
        title={t("gm.combat.health.points")}
      >
        <span className="visually-hidden">{t("gm.combat.health.points")} </span>
        <b>{current}</b>/{max}
        {temporary > 0 && (
          <span className="health-temporary" title={t("gm.combat.health.temporaryLong")}>
            {" "}
            {t("gm.combat.health.temporaryShort", { count: temporary })}
          </span>
        )}
      </span>
      <span className="health-armor">
        <abbr title={t("gm.combat.health.armorClass")}>{t("gm.combat.health.armorShort")}</abbr>{" "}
        {armorClass}
      </span>
    </>
  );
}

/** Three marks for each side. A click on the last one takes it back. */
function DeathSaves({ creature }: { creature: Creature }) {
  const { t } = useTranslation();
  const { change, isBusy } = useCombat();
  const down = creature.markers.find((marker) => marker.type === "down");
  if (!down) return null;
  const { deathSaves } = down;
  const set = (kind: "successes" | "failures", value: number) => {
    if (isBusy) return;
    void change(
      { type: "set_death_saves", creatureId: creature.id, ...deathSaves, [kind]: value },
      (before, after) => describeHealth(t, before, after),
    );
  };
  return (
    <div
      className="death-saves"
      role="group"
      aria-label={t("gm.combat.health.deathSavesOf", { name: creature.name })}
    >
      {(["successes", "failures"] as const).map((kind) => (
        <span key={kind} className="death-saves-side" data-kind={kind}>
          <span aria-hidden="true">{t(`gm.combat.health.${kind}`)}</span>
          {Array.from({ length: MAX_DEATH_SAVES }, (_, index) => {
            const count = index + 1;
            const isMarked = deathSaves[kind] >= count;
            return (
              <button
                key={count}
                type="button"
                aria-pressed={isMarked}
                aria-label={t(`gm.combat.health.${kind}Count`, { count })}
                onClick={() => set(kind, deathSaves[kind] === count ? index : count)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={kind === "successes" ? "M5 12.5l4.5 5L19 7" : "M6 6l12 12M18 6L6 18"} />
                </svg>
              </button>
            );
          })}
        </span>
      ))}
    </div>
  );
}

function Row({ creature }: { creature: Creature }) {
  const { t } = useTranslation();
  return (
    <div className="health">
      <HitPointsField
        creatures={[creature]}
        label={t("gm.combat.health.of", { name: creature.name })}
      />
      <HitPoints creature={creature} />
      <DeathSaves creature={creature} />
    </div>
  );
}

/** For those selected together, also outside the combat. */
function Selected() {
  const { t } = useTranslation();
  const { state, creatures } = useGm();
  const chosen = state.creatures.filter(({ id }) => creatures.selectedIds.includes(id));
  const [first] = chosen;
  const { hasPanel } = useCombat();
  if (!first) return null;
  const isAlone = chosen.length === 1;
  // In the order, its row already says the rest.
  const hasRow =
    hasPanel && state.session.initiative.some(({ creatureId }) => creatureId === first.id);
  return (
    // Another selection starts again: what was typed was for others.
    <section
      key={chosen.map(({ id }) => id).join()}
      className="selected-health"
      aria-label={t("gm.combat.health.title")}
    >
      <h3>
        {isAlone ? first.name : t("gm.combat.health.together", { count: chosen.length })}
        {isAlone && !hasRow && <HitPoints creature={first} />}
      </h3>
      {isAlone && !hasRow && <DeathSaves creature={first} />}
      <div className="selected-health-fields">
        <div>
          <span aria-hidden="true">
            {t(isAlone ? "gm.combat.health.changeOne" : "gm.combat.health.change")}
          </span>
          <HitPointsField
            creatures={chosen}
            label={t(isAlone ? "gm.combat.health.changeOne" : "gm.combat.health.change")}
            isAsked
          />
        </div>
        <div>
          <span aria-hidden="true">{t("gm.combat.health.temporary")}</span>
          <TemporaryField creatures={chosen} />
        </div>
      </div>
    </section>
  );
}

export default { id: "health", order: 10, Row, Selected } satisfies CombatPart;
