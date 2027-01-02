import type { TableState } from "@lucerna/schema";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { CommandInput } from "../../backend/backend.ts";
import { useNotify } from "../../components/notifications.tsx";
import { useBusy } from "../../components/use-busy.ts";
import { GmContext, useGm, type Gm } from "../gm-context.ts";
import { isInside } from "../selection.ts";
import { CombatContext, type Combat } from "./combat-context.ts";
import { describeOrder, describeStep, nameOf } from "./describe.ts";
import { findPlayersOrder } from "./model.ts";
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
    (after: readonly string[]) => describeOrder(t, state, order, after),
    [order, state, t],
  );

  /** One command at a time, so that each knows what the one before it did. */
  const queue = useRef<{ last: Promise<unknown>; waiting: number }>({
    last: Promise.resolve(),
    waiting: 0,
  });
  const inTurn = useCallback(<Value,>(work: () => Promise<Value>): Promise<Value> => {
    const { current } = queue;
    current.waiting++;
    const result = current.last.then(work).finally(() => current.waiting--);
    current.last = result.catch(() => undefined);
    return result;
  }, []);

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
        if ((await inTurn(() => send(command))).ok) showTurn();
      });
    /** With a result of this window still on its way, `stepId` is no longer the last. */
    const undoStep = (stepId: number, { orLater = false } = {}) => {
      const isWaiting = queue.current.waiting > 0;
      run(async () => {
        await inTurn(async () => {
          const last = getState().lastStep?.id;
          const isOld = isWaiting && last !== stepId;
          if (isOld && (!orLater || last === undefined)) return;
          const answer = await send({ type: "undo", stepId: isOld && last ? last : stepId });
          if (answer.ok) showTurn();
        });
      });
    };
    /** Says what was done, with a button to take it back. */
    const sayWithUndo = (text: string) => {
      const stepId = getState().lastStep?.id;
      if (stepId === undefined) return;
      saidStep.current = stepId;
      notify.info(text, TOPIC, { label: t("gm.combat.undo"), run: () => undoStep(stepId) });
    };
    const idsIn = ({ session }: TableState) => session.initiative.map(({ creatureId }) => creatureId); // prettier-ignore
    /** Whatever changes the order says the same about the round. */
    const changeOrder = (command: CommandInput) =>
      inTurn(async () => {
        const before = idsIn(getState());
        const answer = await send(command);
        if (!answer.ok) return false;
        const effects = describeOrder(t, getState(), before, idsIn(getState()));
        if (effects) sayWithUndo(effects);
        return true;
      });
    return {
      isBusy,
      start: () => act({ type: "start_combat" }),
      next: () => turn && act({ type: "next_turn", from: turn }),
      previous: () => turn && act({ type: "previous_turn", from: turn }),
      end: () =>
        run(async () => {
          const answer = await inTurn(() => send({ type: "end_combat" }));
          if (answer.ok) sayWithUndo(t(turn ? "gm.combat.ended" : "gm.combat.emptied"));
        }),
      undo: () => state.lastStep && undoStep(state.lastStep.id, { orLater: true }),
      undoLabel: state.lastStep
        ? t("gm.combat.undoStep", { step: describeStep(t, state, state.lastStep) })
        : null,
      add: (creatureIds) => {
        const combatants = creatureIds.map((creatureId) => ({ creatureId, result: null }));
        return changeOrder({ type: "add_combatants", combatants });
      },
      remove: async (creatureId) => {
        const name = nameOf(state, creatureId);
        const answer = await inTurn(() => send({ type: "remove_combatants", creatureIds: [creatureId] })); // prettier-ignore
        if (answer.ok) sayWithUndo(t("gm.combat.removed", { name }));
        return answer.ok;
      },
      setResults: (results) => changeOrder({ type: "set_initiative", results: [...results] }),
      reorder: (creatureIds) => changeOrder({ type: "reorder_initiative", creatureIds: [...creatureIds] }), // prettier-ignore
      change: (command, describe) =>
        inTurn(async () => {
          const before = getState();
          if (!(await send(command)).ok) return false;
          const after = getState();
          if (after.lastStep?.id === before.lastStep?.id) {
            // Nothing to undo: the last step is still the one before.
            saidStep.current = null;
            notify.info(t("gm.combat.unchanged"), TOPIC);
            return true;
          }
          const text = describe?.(before, after) ?? "";
          if (text !== "") sayWithUndo(text);
          return true;
        }),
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
    inTurn,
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
