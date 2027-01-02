import { MAX_EXHAUSTION, MAX_ROUNDS, type Creature, type StatusMarker } from "@lucerna/schema";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { MarkerIcon } from "../../../markers/MarkerIcon.tsx";
import { markName, reminderOf } from "../../../markers/names.ts";
import { useGm } from "../../gm-context.ts";
import { useCombat } from "../combat-context.ts";
import { nameOf } from "../describe.ts";
import { describeHealth, describeLostView, hasSeeing } from "../health.ts";
import { CustomMarker } from "./CustomMarker.tsx";
import { keyOf, listChoices, refOf, searchMarkers, type MarkerChoice } from "./search.ts";
import { useTip } from "./Tip.tsx";

/** For the one that has the marker. */
const OWN_TURN = "";

/**
 * The markers for the creatures selected together: one click adds one, or takes it away if they all have it. The first
 * letters and Enter do the same.
 */
export function MarkerPalette({ creatures }: { creatures: readonly Creature[] }) {
  const { t } = useTranslation();
  const { state } = useGm();
  const { change, isBusy } = useCombat();
  const noteId = useId();
  const grid = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [rounds, setRounds] = useState("");
  const [countsAt, setCountsAt] = useState<"start" | "end">("end");
  const [turnOf, setTurnOf] = useState(OWN_TURN);
  // It stays for the next markers: one shown by mistake cannot be taken back.
  const [isPrivate, setIsPrivate] = useState(false);
  /** The name of the one to write, while its form is open. */
  const [custom, setCustom] = useState<string | null>(null);
  const [said, setSaid] = useState("");

  const isTyping = text.trim() !== "";
  const { found, name, number } = searchMarkers(t, listChoices(state), text);
  const duration = /^\d{1,6}$/.test(rounds.trim()) ? Number(rounds) : null;
  const isWrong =
    rounds.trim() !== "" && (duration === null || duration < 1 || duration > MAX_ROUNDS);
  const ids = creatures.map(({ id }) => id);
  const order = state.session.initiative.map(({ creatureId }) => creatureId);
  const turnId = order.includes(turnOf) ? turnOf : OWN_TURN;

  const findOwn = (choice: MarkerChoice) =>
    creatures.map(({ markers }) => markers.find((marker) => keyOf(marker) === keyOf(choice)));

  const press = async (choice: MarkerChoice, typed: number | null = null) => {
    if (isBusy || isWrong) return;
    const own = findOwn(choice);
    const isLevel = choice.type === "exhaustion";
    const roundsLeft = duration ?? (isLevel ? null : typed);
    const isGiven = roundsLeft !== null || (isLevel && typed !== null);
    const ref = refOf(choice);
    const label = isLevel ? t("markers.exhaustion") : markName(t, choice);
    const names = t("gm.combat.names", { names: creatures.map((creature) => creature.name) });
    if (!isGiven && ref && own.every((marker) => marker !== undefined)) {
      const isDone = await change({ type: "remove_marker", creatureIds: ids, marker: ref }, (before, after) => describeHealth(t, before, after)); // prettier-ignore
      if (isDone) setSaid(t("gm.combat.markers.removed", { marker: label, name: names }));
    } else {
      const visibility = isPrivate ? "gm_only" : "everyone";
      const isDone = await change(
        {
          type: "add_marker",
          // Who has it already keeps its duration and its level, if no other is asked for.
          creatureIds: isGiven ? ids : ids.filter((_, index) => own[index] === undefined),
          marker: {
            ...choice,
            visibility,
            ...(roundsLeft !== null && {
              roundsLeft,
              ...(turnId !== OWN_TURN && { turnOf: turnId }),
              ...(countsAt === "start" && { countsAt }),
            }),
          },
        },
        (before, after) =>
          [describeHealth(t, before, after), describeLostView(t, before, after, { visibility })]
            .filter(Boolean)
            .join(" "),
      );
      if (!isDone) return;
      setSaid(t("gm.combat.markers.added", { marker: label, name: names }));
      setRounds("");
    }
    setText("");
  };

  /** The arrows go through the icons, which are one stop for Tab. */
  const moveFocus = (event: KeyboardEvent) => {
    const buttons = [...(grid.current?.querySelectorAll("button") ?? [])];
    const index = buttons.indexOf(event.target as HTMLButtonElement);
    const top = buttons[0]?.offsetTop;
    const columns = Math.max(1, buttons.filter(({ offsetTop }) => offsetTop === top).length);
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key];
    if (by === undefined || index < 0) return;
    // Or it would move the token.
    event.preventDefault();
    buttons[Math.min(Math.max(index + by, 0), buttons.length - 1)]?.focus();
  };

  const levels = creatures.flatMap(({ markers }) =>
    markers.flatMap((marker) => (marker.type === "exhaustion" ? marker.level : [])),
  );
  const [first] = found;
  const hint = !isTyping
    ? ""
    : first
      ? t("gm.combat.markers.enter", { marker: markName(t, first) })
      : t("gm.combat.markers.enterNew", { name });

  return (
    <section className="marker-palette" aria-label={t("gm.combat.markers.title")}>
      <div className="marker-options">
        <input
          className="marker-search"
          aria-label={t("gm.combat.markers.search")}
          aria-describedby={noteId}
          data-asked="markers"
          autoComplete="off"
          placeholder={t("gm.combat.markers.searchShort")}
          value={text}
          onChange={({ target }) => setText(target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (event.repeat || !isTyping) return;
              if (first) void press(first, number);
              else setCustom(name);
            } else if (event.key === "Escape" && text !== "") {
              event.stopPropagation();
              setText("");
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              grid.current?.querySelector("button")?.focus();
            }
          }}
        />
        <label className="marker-rounds">
          <input
            aria-label={t("gm.combat.markers.rounds")}
            aria-description={t("gm.combat.markers.roundsHelp")}
            aria-invalid={isWrong}
            autoComplete="off"
            inputMode="numeric"
            placeholder="∞"
            value={rounds}
            onChange={({ target }) => setRounds(target.value)}
          />
          <span aria-hidden="true">{t("gm.combat.markers.roundsShort")}</span>
        </label>
        <label className="marker-private" title={t("gm.combat.markers.privateHelp")}>
          <input
            type="checkbox"
            checked={isPrivate}
            onChange={({ target }) => setIsPrivate(target.checked)}
          />
          {t("gm.combat.markers.private")}
        </label>
      </div>
      <p id={noteId} className="marker-hint" role="status">
        {hint || <span className="visually-hidden">{said}</span>}
      </p>
      {rounds.trim() !== "" && (
        <div className="marker-turns">
          <select
            aria-label={t("gm.combat.markers.when")}
            value={countsAt}
            onChange={({ target }) => setCountsAt(target.value as typeof countsAt)}
          >
            <option value="end">{t("gm.combat.markers.atEnd")}</option>
            <option value="start">{t("gm.combat.markers.atStart")}</option>
          </select>
          <select
            aria-label={t("gm.combat.markers.whose")}
            value={turnId}
            onChange={({ target }) => setTurnOf(target.value)}
          >
            <option value={OWN_TURN}>{t("gm.combat.markers.ownTurn")}</option>
            {order.map((id) => (
              <option key={id} value={id}>
                {t("gm.combat.markers.turnOf", { name: nameOf(state, id) })}
              </option>
            ))}
          </select>
        </div>
      )}
      {isPrivate && hasSeeing(state, ids) && (
        <p className="marker-warning">{t("gm.combat.markers.privateWarning")}</p>
      )}
      <div
        ref={grid}
        className="marker-grid"
        role="group"
        aria-label={t("gm.combat.markers.title")}
        onKeyDown={moveFocus}
      >
        {(isTyping ? found : listChoices(state)).map((choice, index) => (
          <MarkerButton
            key={keyOf(choice)}
            choice={choice}
            own={findOwn(choice)}
            isNext={isTyping && index === 0}
            isPrivate={isPrivate}
            isFirst={index === 0}
            onPress={() => void press(choice, isTyping ? number : null)}
          />
        ))}
        {!isTyping && (
          <button
            type="button"
            className="marker-new"
            tabIndex={-1}
            aria-label={t("gm.combat.markers.custom")}
            title={t("gm.combat.markers.custom")}
            aria-expanded={custom !== null}
            onClick={() => setCustom(custom === null ? "" : null)}
          >
            <span aria-hidden="true">+</span>
          </button>
        )}
      </div>
      {levels.length > 0 && (
        <div className="marker-levels" role="group" aria-label={t("gm.combat.markers.level")}>
          <span aria-hidden="true">{t("markers.exhaustion")}</span>
          {Array.from({ length: MAX_EXHAUSTION }, (_, index) => index + 1).map((level) => (
            <button
              key={level}
              type="button"
              aria-pressed={levels.every((own) => own === level)}
              aria-label={t("markers.exhaustionLevel", { level })}
              onClick={() => void press({ type: "exhaustion", level }, level)}
            >
              {level}
            </button>
          ))}
        </div>
      )}
      {custom !== null && (
        <CustomMarker
          key={custom}
          name={custom}
          onCancel={() => setCustom(null)}
          onCreate={(marker) => {
            setCustom(null);
            void press({ type: "custom", ...marker });
          }}
        />
      )}
    </section>
  );
}

function MarkerButton({
  choice,
  own,
  isNext,
  isPrivate,
  isFirst,
  onPress,
}: {
  choice: MarkerChoice;
  own: readonly (StatusMarker | undefined)[];
  /** What Enter would press. */
  isNext: boolean;
  isPrivate: boolean;
  isFirst: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const count = own.filter((marker) => marker !== undefined).length;
  const shown = own.find((marker) => marker !== undefined);
  const name = choice.type === "exhaustion" ? t("markers.exhaustion") : markName(t, choice);
  const reminder = reminderOf(t, choice);
  const { props, tip } = useTip(
    <>
      <strong>{name}</strong>
      {reminder !== null && <span>{reminder}</span>}
    </>,
  );
  return (
    <>
      <button
        type="button"
        aria-pressed={count === 0 ? false : count === own.length ? true : "mixed"}
        aria-label={name}
        aria-description={reminder ?? undefined}
        data-next={isNext}
        tabIndex={isFirst ? 0 : -1}
        onClick={onPress}
        {...props}
      >
        <MarkerIcon
          mark={shown ?? choice}
          isPrivate={shown ? shown.visibility === "gm_only" : isPrivate}
        />
      </button>
      {tip}
    </>
  );
}
