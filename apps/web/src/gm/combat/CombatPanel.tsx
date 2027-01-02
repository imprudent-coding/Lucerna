import { MAX_COMBATANTS } from "@lucerna/schema";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, IconButton } from "../../components/buttons.tsx";
import { BackIcon } from "../../components/icons.tsx";
import { MenuButton } from "../../components/menu.tsx";
import { useBusy } from "../../components/use-busy.ts";
import { COMBAT_PARTS } from "../extensions.ts";
import { useGm } from "../gm-context.ts";
import { NEXT_KEY, PREVIOUS_KEY, useCombat } from "./combat-context.ts";
import { CombatNews } from "./CombatNews.tsx";
import "./combat.css";
import { InitiativeList } from "./InitiativeList.tsx";
import { rollInitiative } from "./model.ts";

const KEEPS_TYPING = ".combat-list button, .combat-undo, .notification button";

/**
 * A result being typed stays so when one of these is pressed. Saving it would move the row or change what
 * there is to undo, before the click arrives.
 */
function keepTyping(event: MouseEvent): void {
  if (!document.activeElement?.matches(".combat-result[data-typed=true]")) return;
  const { target } = event;
  if (target instanceof Element && target.closest(KEEPS_TYPING)) event.preventDefault();
}

/** The order, the turn and what the GM does with them. */
export function CombatPanel() {
  const { t } = useTranslation();
  const { state } = useGm();
  const { setHasPanel, undo, undoLabel, end, isBusy } = useCombat();
  useEffect(() => {
    setHasPanel(true);
    return () => setHasPanel(false);
  }, [setHasPanel]);
  useEffect(() => {
    document.addEventListener("mousedown", keepTyping);
    return () => document.removeEventListener("mousedown", keepTyping);
  }, []);
  const { initiative, turn } = state.session;
  const startButton = useRef<HTMLButtonElement>(null);
  /** Whose result to type next. A new object each time, as it can be the same creature again. */
  const [asked, setAsked] = useState<{ readonly id: string } | null>(null);
  const active = state.creatures.find(({ id }) => id === turn?.creatureId);

  return (
    <div className="combat">
      <div className="combat-head">
        {active ? <RunningHead /> : <PreparingHead startButton={startButton} />}
        <CombatNews />
      </div>
      {active && COMBAT_PARTS.map(({ id, Turn }) => Turn && <Turn key={id} creature={active} />)}
      {/* With the combat going on, the place is for the order. */}
      {turn && initiative.length > 0 ? (
        <details className="combat-tools">
          <summary>{t("gm.combat.tools")}</summary>
          <Tools onAdded={setAsked} />
        </details>
      ) : (
        <div className="combat-tools">
          <Tools onAdded={setAsked} />
        </div>
      )}
      <InitiativeList
        asked={asked}
        onAsk={setAsked}
        onComplete={() => startButton.current?.focus()}
      >
        {COMBAT_PARTS.map(({ id, Selected }) => Selected && <Selected key={id} />)}
        {(undoLabel !== null || initiative.length > 0) && (
          <div className="combat-foot">
            {undoLabel !== null && (
              <Button
                className="combat-undo"
                aria-keyshortcuts="Control+Z"
                isBlocked={isBusy}
                onClick={undo}
              >
                {undoLabel}
              </Button>
            )}
            {initiative.length > 0 && (
              <Button kind="danger" isBlocked={isBusy} onClick={end}>
                {t(turn ? "gm.combat.end" : "gm.combat.empty")}
              </Button>
            )}
          </div>
        )}
      </InitiativeList>
    </div>
  );
}

function PreparingHead({
  startButton,
}: {
  startButton: React.RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const { initiative } = useGm().state.session;
  const { start, isBusy } = useCombat();
  const waiting = initiative.filter(({ result }) => result === null).length;
  if (initiative.length === 0) {
    return <p className="gm-panel-help">{t("gm.combat.help")}</p>;
  }
  return (
    <>
      <div className="combat-title">
        <h2>{t("gm.combat.preparing")}</h2>
        <p>
          {waiting > 0
            ? t("gm.combat.waiting", { count: waiting })
            : t("gm.combat.ready", { count: initiative.length })}
        </p>
      </div>
      <Button
        ref={startButton}
        kind={waiting > 0 ? "secondary" : "primary"}
        className="combat-main"
        isBlocked={isBusy}
        onClick={start}
      >
        {t("gm.combat.start")}
      </Button>
    </>
  );
}

function RunningHead() {
  const { t } = useTranslation();
  const { state } = useGm();
  const { next, previous, isBusy } = useCombat();
  const { turn, initiative } = state.session;
  if (!turn) return null;
  const isFirst = turn.round === 1 && initiative[0]?.creatureId === turn.creatureId;
  const name = state.creatures.find(({ id }) => id === turn.creatureId)?.name;
  return (
    <>
      <div className="combat-title">
        <h2>{t("gm.combat.round", { round: turn.round })}</h2>
        <p className="combat-active">{name}</p>
      </div>
      <div className="combat-turns">
        <IconButton
          label={t("gm.combat.previous")}
          shortcut={PREVIOUS_KEY}
          icon={<BackIcon />}
          disabled={isFirst}
          onClick={previous}
        />
        <Button
          kind="primary"
          className="combat-main"
          aria-keyshortcuts={NEXT_KEY}
          isBlocked={isBusy}
          // A held Enter must not pass one turn after the other.
          onKeyDown={(event) => event.repeat && event.preventDefault()}
          onClick={next}
        >
          {t("gm.combat.next")} <kbd aria-hidden="true">{NEXT_KEY}</kbd>
        </Button>
      </div>
    </>
  );
}

/** Who takes part, and the dice of the monsters. */
function Tools({ onAdded }: { onAdded: (asked: { id: string } | null) => void }) {
  const { t, i18n } = useTranslation();
  const { state, tokens, selected } = useGm();
  const { add, setResults, isRollShared, shareRolls } = useCombat();
  const [isBusy, run] = useBusy();
  const { initiative } = state.session;
  const resultOf = new Map(initiative.map(({ creatureId, result }) => [creatureId, result]));

  /** The characters first, as the GM asks the players for their results. */
  const listAbsent = (from: typeof tokens) => {
    const { compare } = new Intl.Collator(i18n.language, { numeric: true });
    return from
      .map(({ creature }) => creature)
      .filter(({ id }) => !resultOf.has(id))
      .sort((a, b) =>
        a.kind === b.kind ? compare(a.name, b.name) : a.kind === "character" ? -1 : 1,
      ) // prettier-ignore
      .slice(0, MAX_COMBATANTS - initiative.length);
  };
  const addAll = (creatures: ReturnType<typeof listAbsent>) =>
    run(async () => {
      if (!(await add(creatures.map(({ id }) => id)))) return;
      const [first] = creatures;
      onAdded(first?.kind === "character" ? { id: first.id } : null);
    });
  const onScene = listAbsent(tokens);
  const chosen = listAbsent(selected);

  const monsters = state.creatures.filter(({ id, kind }) => kind === "monster" && resultOf.has(id));
  const waiting = monsters.filter(({ id }) => resultOf.get(id) === null);
  const roll = (who: typeof monsters) =>
    run(async () => {
      const results = rollInitiative(who, { isShared: isRollShared });
      await setResults(results);
    });
  const hasTemplates = monsters.some((one) => one.kind === "monster" && one.templateId);

  return (
    <>
      {chosen.length > 0 && (
        <Button isBusy={isBusy} onClick={() => addAll(chosen)}>
          {t("gm.combat.addSelected", { count: chosen.length })}
        </Button>
      )}
      {onScene.length > 0 && (
        <Button
          kind={initiative.length === 0 ? "primary" : "secondary"}
          isBusy={isBusy}
          onClick={() => addAll(onScene)}
        >
          {t("gm.combat.addAll", { count: onScene.length })}
        </Button>
      )}
      {tokens.length === 0 && initiative.length === 0 && (
        <p className="gm-panel-help">{t("gm.combat.noTokens")}</p>
      )}
      {monsters.length > 0 && (
        <div className="combat-roll">
          <Button
            isBusy={isBusy}
            isBlocked={waiting.length === 0}
            onClick={() => roll(waiting)}
            aria-description={t("gm.combat.rollHelp")}
          >
            {t("gm.combat.roll")}
          </Button>
          <MenuButton
            label={t("gm.combat.rollOptions")}
            isFloating
            items={[
              { label: t("gm.combat.rollAgain"), onSelect: () => roll(monsters) },
              ...(hasTemplates
                ? [false, true].map((isShared) => ({
                    label: t(isShared ? "gm.combat.rollShared" : "gm.combat.rollEach"),
                    isChecked: isShared === isRollShared,
                    onSelect: () => shareRolls(isShared),
                  }))
                : []),
            ]}
          >
            <span aria-hidden="true">⋯</span>
          </MenuButton>
        </div>
      )}
    </>
  );
}
