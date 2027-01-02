import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CommandInput } from "../../backend/backend.ts";
import { useNotify } from "../../components/notifications.tsx";
import { useBusy } from "../../components/use-busy.ts";
import { GmContext, useGm, type Gm } from "../gm-context.ts";
import { isInside } from "../selection.ts";
import { CombatContext, type Combat } from "./combat-context.ts";
import { describeStep, nameOf } from "./describe.ts";
import { findEffects, findPlayersOrder } from "./model.ts";
import { NO_NEWS, readStep } from "./news.ts";

/** A message about the order is no longer true after the next one. */
const TOPIC = "combat";

/** What all the GM screen uses, with the combat. */
export function GmProvider({ gm, children }: { gm: Gm; children: ReactNode }) {
  return (
    <GmContext value={gm}>
      <CombatProvider>{children}</CombatProvider>
    </GmContext>
  );
}

function CombatProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const notify = useNotify();
  const { state, getState, send, tokens, view } = useGm();
  const [isBusy, run] = useBusy();
  const [hasPanel, setHasPanel] = useState(false);
  const [isRollShared, shareRolls] = useState(false);

  const [news, setNews] = useState(() => readStep(NO_NEWS, state));
  const current = readStep(news, state);
  if (current !== news) setNews(current);
  const dismiss = useCallback(
    (key?: string) =>
      setNews((last) => ({
        ...last,
        items: key === undefined ? [] : last.items.filter((item) => item.key !== key),
      })),
    [],
  );

  const { initiative, turn } = state.session;
  const order = useMemo(() => initiative.map(({ creatureId }) => creatureId), [initiative]);
  const players = useMemo(() => findPlayersOrder(state), [state]);
  const warning = useMemo(() => {
    if (!turn || players.isPaused || players.turnId === turn.creatureId) return null;
    const name = nameOf(state, turn.creatureId);
    const seen = players.turnId === undefined ? undefined : nameOf(state, players.turnId);
    return seen === undefined
      ? t("gm.combat.hiddenTurnFirst", { name })
      : t("gm.combat.hiddenTurn", { name, seen });
  }, [turn, players, state, t]);

  const describeEffects = useCallback(
    (after: readonly string[]) => {
      const { skipped, again } = findEffects(order, after, turn?.creatureId);
      const namesOf = (ids: readonly string[]) => ids.flatMap((id) => nameOf(state, id) ?? []);
      if (!turn || skipped.length + again.length === 0) return "";
      return [
        t("gm.combat.keepsTurn", { name: nameOf(state, turn.creatureId) }),
        skipped.length > 0 && t("gm.combat.skipped", { names: namesOf(skipped) }),
        again.length > 0 && t("gm.combat.again", { names: namesOf(again) }),
      ]
        .filter(Boolean)
        .join(" ");
    },
    [order, turn, state, t],
  );

  /** The step of the message shown, whose button takes back only that one. */
  const saidStep = useRef<number | null>(null);
  const lastId = state.lastStep?.id;
  useEffect(() => {
    if (saidStep.current === null || saidStep.current === lastId) return;
    saidStep.current = null;
    notify.withdraw(TOPIC);
  }, [lastId, notify]);

  const combat = useMemo<Combat>(() => {
    const showTurn = () => {
      const id = getState().session.turn?.creatureId;
      const token = tokens.find(({ creature }) => creature.id === id);
      if (token && view && !isInside(token.position, view.visibleRect)) {
        view.centerOn(token.position, { animate: true });
      }
    };
    const act = (command: CommandInput) =>
      run(async () => {
        const answer = await send(command);
        if (!answer.ok) return;
        showTurn();
      });
    const undoStep = (stepId: number) => act({ type: "undo", stepId });
    /** Says what was done, with a button to take it back. */
    const sayWithUndo = (text: string) => {
      const stepId = getState().lastStep?.id;
      if (stepId === undefined) return;
      saidStep.current = stepId;
      notify.info(text, TOPIC, { label: t("gm.combat.undo"), run: () => undoStep(stepId) });
    };
    return {
      isBusy,
      start: () => act({ type: "start_combat" }),
      next: () => turn && act({ type: "next_turn", from: turn }),
      previous: () => turn && act({ type: "previous_turn", from: turn }),
      end: () =>
        run(async () => {
          const answer = await send({ type: "end_combat" });
          if (answer.ok) sayWithUndo(t(turn ? "gm.combat.ended" : "gm.combat.emptied"));
        }),
      undo: () => state.lastStep && undoStep(state.lastStep.id),
      undoLabel: state.lastStep
        ? t("gm.combat.undoStep", { step: describeStep(t, state, state.lastStep) })
        : null,
      add: async (creatureIds) => {
        const combatants = creatureIds.map((creatureId) => ({ creatureId, result: null }));
        return (await send({ type: "add_combatants", combatants })).ok;
      },
      remove: async (creatureId) => {
        const name = nameOf(state, creatureId);
        const answer = await send({ type: "remove_combatants", creatureIds: [creatureId] });
        if (answer.ok) sayWithUndo(t("gm.combat.removed", { name }));
        return answer.ok;
      },
      reorder: async (creatureIds) => {
        const effects = describeEffects(creatureIds);
        const answer = await send({ type: "reorder_initiative", creatureIds: [...creatureIds] });
        if (answer.ok && effects) sayWithUndo(effects);
        return answer.ok;
      },
      describeEffects,
      warning,
      knownIds: players.ids,
      news: current.items,
      dismiss,
      hasPanel,
      setHasPanel,
      isRollShared,
      shareRolls,
    };
  }, [
    isBusy,
    run,
    send,
    notify,
    getState,
    tokens,
    view,
    turn,
    state,
    t,
    describeEffects,
    warning,
    players,
    current,
    dismiss,
    hasPanel,
    isRollShared,
  ]);
  return <CombatContext value={combat}>{children}</CombatContext>;
}
